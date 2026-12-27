import { distanceFromRouteMeters, sampleRouteCoordinates } from './route.js';

const OVERPASS_URLS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
];

export function buildCyclingNetworkQuery(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    throw new Error('Géométrie de route invalide pour la recherche cyclable.');
  }
  const samples = sampleRouteCoordinates(coordinates, 1000, 120);
  const selectors = samples.flatMap(({ coordinate: [longitude, latitude] }) => {
    const point = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
    return [
      `way(around:120,${point})["highway"="cycleway"];`,
      `way(around:120,${point})["highway"="path"]["bicycle"~"^(yes|designated)$"];`,
      `way(around:120,${point})["cycleway"];`,
      `relation(around:300,${point})["route"="bicycle"];`,
    ];
  });
  return `[out:json][timeout:35];(${selectors.join('')});out geom;`;
}

export function buildCyclingAreaQuery(bounds) {
  const { south, west, north, east } = bounds ?? {};
  if (
    ![south, west, north, east].every(Number.isFinite) ||
    north <= south ||
    east <= west
  ) {
    throw new Error('Limites de carte invalides pour la recherche cyclable.');
  }
  const centerLatitude = ((south + north) / 2).toFixed(5);
  const centerLongitude = ((west + east) / 2).toFixed(5);
  const center = `around:2500,${centerLatitude},${centerLongitude}`;
  return `[out:json][timeout:35];(` +
    `way(${center})["highway"="cycleway"];` +
    `way(${center})["highway"="path"]["bicycle"~"^(yes|designated)$"];` +
    `way(${center})["cycleway"];` +
    ');out geom;';
}

function geometryCoordinates(geometry) {
  return (geometry ?? [])
    .filter((point) => Number.isFinite(point.lon) && Number.isFinite(point.lat))
    .map((point) => [point.lon, point.lat]);
}

function isNearRoute(featureCoordinates, route, maximumDistance = 100) {
  return featureCoordinates.some((coordinate) => (
    distanceFromRouteMeters(coordinate, route) <= maximumDistance
  ));
}

function isCycleway(tags = {}) {
  return (
    tags.highway === 'cycleway' ||
    Boolean(tags.cycleway) ||
    (tags.highway === 'path' && ['yes', 'designated'].includes(tags.bicycle))
  );
}

export function analyzeCyclingInfrastructure(coordinates, elements) {
  if (
    !Array.isArray(coordinates) ||
    coordinates.length < 2 ||
    !Array.isArray(elements)
  ) {
    throw new Error('Données invalides pour analyser le réseau cyclable.');
  }

  const route = { geometry: { coordinates } };
  const features = new Map();
  const addFeature = (id, name, kind, lineCoordinates) => {
    if (
      lineCoordinates.length < 2 ||
      !isNearRoute(lineCoordinates, route) ||
      features.size >= 3000
    ) {
      return;
    }
    const key = String(id);
    const feature = {
      type: 'Feature',
      properties: { id, name, kind },
      geometry: { type: 'LineString', coordinates: lineCoordinates },
    };
    const previous = features.get(key);
    if (!previous || kind === 'ravel') features.set(key, feature);
  };

  for (const element of elements) {
    if (element.type === 'way' && isCycleway(element.tags)) {
      addFeature(
        `way-${element.id}`,
        element.tags.name ?? 'Piste cyclable',
        'cycleway',
        geometryCoordinates(element.geometry),
      );
      continue;
    }
    if (element.type !== 'relation' || element.tags?.route !== 'bicycle') continue;

    const routeName = element.tags.name ?? element.tags.ref ?? 'Itinéraire cyclable';
    const tagsForName = `${routeName} ${element.tags.operator ?? ''}`;
    const kind = /ravel/i.test(tagsForName) ? 'ravel' : 'bicycle-route';
    for (const member of element.members ?? []) {
      if (member.type !== 'way') continue;
      addFeature(
        `way-${member.ref}`,
        routeName,
        kind,
        geometryCoordinates(member.geometry),
      );
    }
  }

  return { type: 'FeatureCollection', features: [...features.values()] };
}

export function analyzeCyclingArea(elements) {
  if (!Array.isArray(elements)) {
    throw new Error('Données cyclables invalides pour la zone affichée.');
  }
  const maximumAreaFeatures = 300;
  const features = new Map();
  let truncated = false;
  const addFeature = (id, name, kind, lineCoordinates) => {
    if (lineCoordinates.length < 2) return;
    const key = String(id);
    if (!features.has(key) && features.size >= maximumAreaFeatures) {
      truncated = true;
      return;
    }
    if (!features.has(key) || kind === 'ravel') {
      features.set(key, {
        type: 'Feature',
        properties: { id, name, kind },
        geometry: { type: 'LineString', coordinates: lineCoordinates },
      });
    }
  };

  for (const element of elements) {
    if (element.type === 'way' && isCycleway(element.tags)) {
      addFeature(
        `way-${element.id}`,
        element.tags.name ?? 'Piste cyclable',
        'cycleway',
        geometryCoordinates(element.geometry),
      );
      continue;
    }
    if (element.type !== 'relation' || element.tags?.route !== 'bicycle') continue;

    const routeName = element.tags.name ?? element.tags.ref ?? 'Itinéraire cyclable';
    const kind = /ravel/i.test(`${routeName} ${element.tags.operator ?? ''}`)
      ? 'ravel'
      : 'bicycle-route';
    for (const member of element.members ?? []) {
      if (member.type !== 'way') continue;
      addFeature(
        `way-${member.ref}`,
        routeName,
        kind,
        geometryCoordinates(member.geometry),
      );
    }
  }
  return {
    type: 'FeatureCollection',
    features: [...features.values()],
    truncated,
  };
}

async function fetchCyclingElements(query, signal) {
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
        lastError = new Error('OpenStreetMap a renvoyé des données cyclables invalides.');
        continue;
      }
      return data.elements;
    } catch (requestError) {
      if (signal?.aborted) throw requestError;
      lastError = requestError;
    }
  }
  throw new Error(lastError?.message ?? 'Les itinéraires cyclables sont indisponibles.');
}

export async function fetchCyclingInfrastructure(coordinates, { signal } = {}) {
  const elements = await fetchCyclingElements(
    buildCyclingNetworkQuery(coordinates),
    signal,
  );
  return analyzeCyclingInfrastructure(coordinates, elements);
}

export async function fetchCyclingInfrastructureInArea(bounds, { signal } = {}) {
  const elements = await fetchCyclingElements(buildCyclingAreaQuery(bounds), signal);
  return analyzeCyclingArea(elements);
}
