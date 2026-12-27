const OVERPASS_URLS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
];

export function buildParkAndRideQuery(bounds) {
  const { south, west, north, east } = bounds ?? {};
  if (
    ![south, west, north, east].every(Number.isFinite) ||
    north <= south ||
    east <= west
  ) {
    throw new Error('Limites de carte invalides pour la recherche de parkings relais.');
  }
  const bbox = [south, west, north, east].map((value) => value.toFixed(5)).join(',');
  return `[out:json][timeout:25];(` +
    `nwr["amenity"="parking"]["parking"~"^(park_and_ride|park_ride)$"](${bbox});` +
    `nwr["amenity"="parking"]["park_ride"~"^(yes|designated)$"](${bbox});` +
    `nwr["amenity"="parking"]["name"~"P\\\\+R|Park.?Ride|Parc Relais|Parkeren en Reizen",i](${bbox});` +
    ');out center tags;';
}

function getCoordinates(element) {
  const point = element.center ?? element;
  if (Number.isFinite(point.lon) && Number.isFinite(point.lat)) {
    return [point.lon, point.lat];
  }
  if (!Array.isArray(element.geometry) || !element.geometry.length) return null;
  const coordinates = element.geometry.filter((item) => (
    Number.isFinite(item.lon) && Number.isFinite(item.lat)
  ));
  if (!coordinates.length) return null;
  return [
    coordinates.reduce((sum, item) => sum + item.lon, 0) / coordinates.length,
    coordinates.reduce((sum, item) => sum + item.lat, 0) / coordinates.length,
  ];
}

function isParkAndRide(tags) {
  return (
    tags.amenity === 'parking' &&
    (
      ['park_and_ride', 'park_ride'].includes(tags.parking) ||
      ['yes', 'designated'].includes(tags.park_ride) ||
      /(?:^|[^a-z])(?:p\s*\+\s*r|park\s*(?:and|&)\s*ride|parc relais|parkeren en reizen)(?:$|[^a-z])/i
        .test(tags.name ?? '')
    )
  );
}

function getFeeDetails(tags) {
  const condition = tags['fee:conditional'] ?? tags.fee_conditional ?? '';
  if (tags.fee === 'no') {
    return { free: true, text: 'Gratuit indiqué dans OpenStreetMap.' };
  }
  if (condition && /\bno\s*@/i.test(condition)) {
    const transitCondition = /public.?transport|transit|ticket|mobib|stib|mivb|metro|abonnement/i
      .test(condition);
    return {
      free: transitCondition,
      text: transitCondition
        ? `Gratuit sous condition : ${condition}`
        : `Gratuité conditionnelle indiquée : ${condition}`,
    };
  }
  if (tags.fee === 'yes') {
    return { free: false, text: 'Tarif à payer ou conditions particulières à vérifier.' };
  }
  return { free: false, text: 'Tarif non renseigné; vérifiez les conditions de l’exploitant.' };
}

export function analyzeParkAndRideElements(elements) {
  if (!Array.isArray(elements)) {
    throw new Error('Données de parkings relais invalides.');
  }
  const results = [];
  const seen = new Set();
  for (const element of elements) {
    const tags = element?.tags;
    if (
      !tags ||
      !isParkAndRide(tags) ||
      ['private', 'no'].includes(tags.access)
    ) continue;
    const coordinates = getCoordinates(element);
    if (!coordinates) continue;

    const key = `${String(tags.name ?? 'P+R').toLowerCase()}|${coordinates[0].toFixed(4)},${coordinates[1].toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const fee = getFeeDetails(tags);
    results.push({
      id: `${element.type ?? 'osm'}-${element.id ?? key}`,
      name: tags.name ?? 'Parking relais',
      longitude: coordinates[0],
      latitude: coordinates[1],
      feeText: fee.text,
      freeWithTransit: fee.free,
      website: tags.website ?? tags['contact:website'] ?? '',
    });
    if (results.length >= 500) break;
  }
  return results;
}

export async function fetchParkAndRide(bounds, { signal } = {}) {
  const query = buildParkAndRideQuery(bounds);
  let lastError;
  for (const endpoint of OVERPASS_URLS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal,
      });
      if (!response.ok) {
        lastError = new Error(`OpenStreetMap indisponible (${response.status}).`);
        continue;
      }
      const data = await response.json();
      if (!Array.isArray(data.elements)) {
        lastError = new Error('OpenStreetMap a renvoyé des données de parkings invalides.');
        continue;
      }
      return analyzeParkAndRideElements(data.elements);
    } catch (requestError) {
      if (signal?.aborted) throw requestError;
      lastError = requestError;
    }
  }
  throw new Error(lastError?.message ?? 'Les parkings relais sont indisponibles.');
}
