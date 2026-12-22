function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function formatPhotonFeature(feature) {
  const properties = feature?.properties;
  const coordinates = feature?.geometry?.coordinates;
  if (
    !properties ||
    !Array.isArray(coordinates) ||
    !Number.isFinite(coordinates[0]) ||
    !Number.isFinite(coordinates[1])
  ) {
    return null;
  }

  const street = properties.street ?? '';
  const houseNumber = properties.housenumber ?? '';
  const streetAddress = [street, houseNumber].filter(Boolean).join(' ');
  const name = properties.name && normalizeText(properties.name) !== normalizeText(street)
    ? properties.name
    : '';
  const label = [
    name,
    streetAddress || properties.name,
    properties.postcode,
    properties.city ?? properties.locality,
  ].filter(Boolean).join(', ');

  if (!label) return null;
  return {
    label,
    longitude: coordinates[0],
    latitude: coordinates[1],
  };
}

export function mergeAddressCache(existing, results, maximumEntries = 300) {
  if (!Array.isArray(results) || !Number.isInteger(maximumEntries) || maximumEntries < 1) {
    throw new Error('Données invalides pour enregistrer les adresses.');
  }

  const merged = [];
  const seen = new Set();
  for (const result of [...results, ...(Array.isArray(existing) ? existing : [])]) {
    if (
      typeof result?.label !== 'string' ||
      !Number.isFinite(result.longitude) ||
      !Number.isFinite(result.latitude)
    ) {
      continue;
    }
    const key = `${result.longitude.toFixed(5)},${result.latitude.toFixed(5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({
      label: result.label,
      longitude: result.longitude,
      latitude: result.latitude,
    });
    if (merged.length >= maximumEntries) break;
  }
  return merged;
}

export function searchCachedAddresses(query, cache = [], savedPlaces = [], limit = 6) {
  const tokens = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];

  const candidates = [
    ...(Array.isArray(cache) ? cache : []),
    ...(Array.isArray(savedPlaces) ? savedPlaces.map((place) => ({
      label: place.label ?? place.name,
      longitude: place.longitude,
      latitude: place.latitude,
    })) : []),
  ];
  const results = [];
  const seen = new Set();
  for (const result of candidates) {
    if (
      typeof result?.label !== 'string' ||
      !Number.isFinite(result.longitude) ||
      !Number.isFinite(result.latitude)
    ) {
      continue;
    }
    const label = normalizeText(result.label);
    if (!tokens.every((token) => label.includes(token))) continue;
    const key = `${result.longitude.toFixed(5)},${result.latitude.toFixed(5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      label: result.label,
      longitude: result.longitude,
      latitude: result.latitude,
    });
    if (results.length >= limit) break;
  }
  return results;
}
