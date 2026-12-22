function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeHouseNumber(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '');
}

export function extractHouseNumber(query) {
  const parts = String(query ?? '').trim().split(',').map((part) => part.trim());
  const numberPattern = '(\\d+\\s*(?:bis|ter|quater|[a-z])?(?:\\s*[-/]\\s*\\d+\\s*[a-z]?)?)';
  const firstPart = parts[0] ?? '';
  let match = firstPart.match(new RegExp(`^${numberPattern}\\s+.+$`, 'i'));
  if (match) return normalizeHouseNumber(match[1]);

  match = firstPart.match(new RegExp(`(?:^|\\s)${numberPattern}$`, 'i'));
  if (match) return normalizeHouseNumber(match[1]);

  if (parts.length > 1 && /^\d[\da-z/-]*$/i.test(firstPart) && !/^\d{4}$/.test(firstPart)) {
    return normalizeHouseNumber(firstPart);
  }
  const separateNumber = parts.slice(1).find((part) => (
    /^\d[\da-z/-]*(?:\s*(?:bis|ter|quater))?$/i.test(part) &&
    !/^\d{4}$/.test(part)
  ));
  if (separateNumber) return normalizeHouseNumber(separateNumber);

  match = String(query ?? '').match(new RegExp(`\\b${numberPattern}\\s+\\d{4}\\b`, 'i'));
  return match ? normalizeHouseNumber(match[1]) : '';
}

export function buildPhotonSearchUrl(query) {
  const houseNumber = extractHouseNumber(query);
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', query.trim());
  url.searchParams.set('limit', houseNumber ? '20' : '6');
  url.searchParams.set('lang', 'fr');
  url.searchParams.set('bbox', '2.54,49.48,6.40,51.51');
  if (houseNumber) url.searchParams.set('layer', 'house');
  return url.href;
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
  const name = properties.name &&
    ![street, streetAddress].some((addressPart) => (
      normalizeText(properties.name) === normalizeText(addressPart)
    ))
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

export function formatPhotonResults(features, query, limit = 6) {
  if (!Array.isArray(features) || !Number.isInteger(limit) || limit < 1) return [];
  const requestedHouseNumber = extractHouseNumber(query);
  const formatted = features
    .map((feature) => ({ feature, result: formatPhotonFeature(feature) }))
    .filter(({ result }) => result);
  const relevant = requestedHouseNumber
    ? formatted.filter(({ feature, result }) => {
      const propertyNumber = normalizeHouseNumber(feature.properties?.housenumber);
      const label = ` ${normalizeText(result.label)} `;
      const labelNumber = ` ${normalizeText(requestedHouseNumber)} `;
      return propertyNumber === requestedHouseNumber || label.includes(labelNumber);
    })
    : formatted;

  const results = [];
  const seen = new Set();
  for (const { result } of relevant) {
    const key = `${result.longitude.toFixed(5)},${result.latitude.toFixed(5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(result);
    if (results.length >= limit) break;
  }
  return results;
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
  const requestedHouseNumber = extractHouseNumber(query);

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
    if (
      requestedHouseNumber &&
      normalizeHouseNumber(extractHouseNumber(result.label)) !== requestedHouseNumber
    ) continue;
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
