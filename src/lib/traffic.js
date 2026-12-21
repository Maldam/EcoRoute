import { countComplexTurns, distanceFromRouteMeters } from './route.js';

const TRAFFIC_CACHE_KEY = 'ecoroute-traffic-cache';
const TOMTOM_API_BASE = 'https://api.tomtom.com';
const MAX_INCIDENT_BBOX_AREA_KM2 = 9000;
const MAX_INCIDENT_BBOX_COUNT = 16;

export function getTomTomApiKey() {
  return import.meta.env.VITE_TOMTOM_API_KEY?.trim() ?? '';
}

function getRoutePoints(route) {
  return route.legs?.flatMap((leg) => leg.points ?? []) ?? route.points ?? [];
}

function getRouteSections(route) {
  return [
    ...(route.sections ?? []),
    ...(route.legs ?? []).flatMap((leg) => leg.sections ?? []),
  ];
}

function getGuidanceInstructions(route) {
  return route.guidance?.instructions ??
    route.legs?.flatMap((leg) => leg.guidance?.instructions ?? []) ??
    [];
}

function normalizeInstruction(instruction, previousOffset) {
  const offset = Number.isFinite(instruction.routeOffsetInMeters)
    ? instruction.routeOffsetInMeters
    : previousOffset;
  const text = instruction.message ?? instruction.instruction ?? 'Continuez tout droit';
  const movement = `${instruction.maneuver ?? ''} ${text}`.toLowerCase();
  const modifier = /left|gauche/.test(movement)
    ? 'left'
    : /right|droite/.test(movement)
      ? 'right'
      : '';
  return {
    step: {
      distance: Math.max(0, offset - previousOffset),
      name: instruction.street ?? '',
      maneuver: {
        type: modifier ? 'turn' : 'continue',
        modifier,
        instruction: text,
      },
    },
    offset,
  };
}

export function normalizeTomTomRoute(route, index = 0) {
  const points = getRoutePoints(route);
  const coordinates = points
    .filter((point) => Number.isFinite(point.longitude) && Number.isFinite(point.latitude))
    .map((point) => [point.longitude, point.latitude]);
  const distance = route.summary?.lengthInMeters;
  const duration = route.summary?.travelTimeInSeconds;

  if (
    coordinates.length < 2 ||
    !Number.isFinite(distance) ||
    !Number.isFinite(duration)
  ) {
    throw new Error('TomTom a renvoyé un itinéraire incomplet.');
  }

  let previousOffset = 0;
  const steps = getGuidanceInstructions(route).map((instruction) => {
    const normalized = normalizeInstruction(instruction, previousOffset);
    previousOffset = normalized.offset;
    return normalized.step;
  });
  const trafficSections = getRouteSections(route)
    .filter((section) => (
      section.sectionType?.toUpperCase() === 'TRAFFIC' &&
      Number.isInteger(section.startPointIndex) &&
      Number.isInteger(section.endPointIndex) &&
      section.endPointIndex > section.startPointIndex
    ))
    .map((section) => ({
      startIndex: section.startPointIndex,
      endIndex: section.endPointIndex,
      delayInSeconds: section.delayInSeconds ?? 0,
      magnitudeOfDelay: section.magnitudeOfDelay ?? 0,
      category: section.simpleCategory ?? '',
    }))
    .filter((section) => (
      section.delayInSeconds > 0 ||
      section.magnitudeOfDelay > 0 ||
      (section.category && section.category.toUpperCase() !== 'FREE')
    ));

  const raw = {
    geometry: { type: 'LineString', coordinates },
    legs: [{ steps }],
  };
  return {
    raw,
    id: `tomtom-route-${index}`,
    distance,
    duration,
    complexTurns: countComplexTurns(raw),
    source: 'tomtom',
    trafficDelaySeconds: route.summary.trafficDelayInSeconds ?? null,
    trafficSections,
  };
}

async function fetchTomTomJson(url, signal) {
  const response = await fetch(url, { signal, cache: 'no-store' });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Réponse TomTom illisible (${response.status}).`);
  }
  if (!response.ok) {
    const message = data.error?.description ?? data.error?.message ?? data.message;
    throw new Error(message || `Service TomTom indisponible (${response.status}).`);
  }
  return data;
}

export async function fetchTomTomRoutes(
  origin,
  destination,
  { apiKey, mode, signal, via = [] },
) {
  if (!apiKey) throw new Error('La clé API TomTom n’est pas configurée.');

  const locations = [
    origin,
    ...via,
    [destination.longitude, destination.latitude],
  ].map(([longitude, latitude]) => `${latitude},${longitude}`).join(':');
  const url = new URL(`${TOMTOM_API_BASE}/routing/1/calculateRoute/${locations}/json`);
  url.searchParams.set('key', apiKey);
  url.searchParams.set('routeType', mode === 'economical' ? 'eco' : 'fastest');
  url.searchParams.set('traffic', 'true');
  url.searchParams.set('departAt', 'now');
  url.searchParams.set('maxAlternatives', '2');
  url.searchParams.set('instructionsType', 'text');
  url.searchParams.set('language', 'fr-FR');
  url.searchParams.set('sectionType', 'traffic');

  const data = await fetchTomTomJson(url, signal);
  if (!Array.isArray(data.routes) || data.routes.length === 0) {
    throw new Error('TomTom n’a trouvé aucun itinéraire.');
  }
  return data.routes.map(normalizeTomTomRoute);
}

function boundingBox(route) {
  const coordinates = route?.raw?.geometry?.coordinates ?? [];
  if (coordinates.length < 2) throw new Error('Géométrie de route invalide.');

  const longitudes = coordinates.map((coordinate) => coordinate[0]);
  const latitudes = coordinates.map((coordinate) => coordinate[1]);
  const padding = 0.015;
  return [
    Math.min(...longitudes) - padding,
    Math.min(...latitudes) - padding,
    Math.max(...longitudes) + padding,
    Math.max(...latitudes) + padding,
  ];
}

function boxAreaKm2([minLon, minLat, maxLon, maxLat]) {
  const longitudeKm = (maxLon - minLon) * 111.32 *
    Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const latitudeKm = (maxLat - minLat) * 111.32;
  return longitudeKm * latitudeKm;
}

export function splitIncidentBounds(bounds) {
  if (boxAreaKm2(bounds) <= MAX_INCIDENT_BBOX_AREA_KM2) return [bounds];

  const [minLon, minLat, maxLon, maxLat] = bounds;
  const middleLatitude = (minLat + maxLat) / 2;
  const longitudeWidthKm = (maxLon - minLon) *
    Math.cos(middleLatitude * Math.PI / 180);
  const latitudeHeightKm = maxLat - minLat;
  const splitLongitude = longitudeWidthKm >= latitudeHeightKm;
  const middle = splitLongitude ? (minLon + maxLon) / 2 : middleLatitude;
  const boxes = splitLongitude
    ? [[minLon, minLat, middle, maxLat], [middle, minLat, maxLon, maxLat]]
    : [[minLon, minLat, maxLon, middle], [minLon, middle, maxLon, maxLat]];

  const result = boxes.flatMap(splitIncidentBounds);
  if (result.length > MAX_INCIDENT_BBOX_COUNT) {
    throw new Error('La zone de circulation est trop vaste pour interroger TomTom.');
  }
  return result;
}

export async function fetchTomTomIncidents(route, { apiKey, signal }) {
  if (!apiKey) throw new Error('La clé API TomTom n’est pas configurée.');

  const fields = '{incidents{type,geometry{type,coordinates},properties{id,iconCategory,events{description},delay,startTime,endTime,from,to,roadNumbers}}}';
  const incidents = [];
  for (const bounds of splitIncidentBounds(boundingBox(route))) {
    const url = new URL(`${TOMTOM_API_BASE}/traffic/services/5/incidentDetails`);
    url.searchParams.set('key', apiKey);
    url.searchParams.set('bbox', bounds.join(','));
    url.searchParams.set('fields', fields);
    url.searchParams.set('language', 'fr-FR');
    url.searchParams.set('timeValidityFilter', 'present');
    const data = await fetchTomTomJson(url, signal);
    if (!Array.isArray(data.incidents)) {
      throw new Error('TomTom a renvoyé une liste d’incidents invalide.');
    }
    incidents.push(...data.incidents);
  }

  const unique = new Map();
  for (const incident of incidents) {
    const id = incident.properties?.id;
    unique.set(id ?? JSON.stringify(incident.geometry), incident);
  }
  return {
    savedAt: Date.now(),
    features: [...unique.values()],
  };
}

export function readTrafficCache() {
  const value = localStorage.getItem(TRAFFIC_CACHE_KEY);
  if (!value) return null;

  let snapshot;
  try {
    snapshot = JSON.parse(value);
  } catch {
    throw new Error('Le cache de circulation est illisible. Effacez les données du navigateur.');
  }
  if (
    !Number.isFinite(snapshot.savedAt) ||
    !Array.isArray(snapshot.features) ||
    snapshot.features.some((feature) => !feature?.geometry || !feature?.properties)
  ) {
    throw new Error('Le cache de circulation est invalide. Effacez les données du navigateur.');
  }
  return snapshot;
}

export function saveTrafficCache(snapshot) {
  if (
    !Number.isFinite(snapshot?.savedAt) ||
    !Array.isArray(snapshot.features)
  ) {
    throw new Error('Les données de circulation reçues sont invalides.');
  }
  localStorage.setItem(TRAFFIC_CACHE_KEY, JSON.stringify(snapshot));
}

function geometryCoordinates(geometry) {
  const coordinates = [];
  function collect(value) {
    if (
      Array.isArray(value) &&
      value.length >= 2 &&
      Number.isFinite(value[0]) &&
      Number.isFinite(value[1])
    ) {
      coordinates.push(value);
      return;
    }
    if (Array.isArray(value)) value.forEach(collect);
  }
  collect(geometry?.coordinates);
  return coordinates;
}

export function incidentsNearRoute(features, routeGeometry, maximumDistance = 1500) {
  const route = { geometry: routeGeometry };
  return features.filter((feature) => (
    geometryCoordinates(feature.geometry).some((coordinate) => (
      distanceFromRouteMeters(coordinate, route) <= maximumDistance
    ))
  ));
}

export function formatTrafficAge(savedAt, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - savedAt) / 60000));
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return `il y a ${days} j ${hours % 24} h`;
}

export function trafficCategoryLabel(category) {
  const labels = {
    1: 'Accident',
    6: 'Embouteillage',
    7: 'Voie fermée',
    8: 'Route fermée',
    9: 'Travaux',
    14: 'Véhicule en panne',
  };
  return labels[category] ?? 'Incident de circulation';
}
