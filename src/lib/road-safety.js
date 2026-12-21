import { haversineMeters, pointToSegmentDistanceMeters } from './route.js';

const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const MAX_QUERY_SAMPLES = 180;
const MAX_MATCH_DISTANCE_METERS = 45;

function routeSamples(coordinates) {
  const segmentDistances = [];
  let totalDistance = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const distance = haversineMeters(coordinates[index - 1], coordinates[index]);
    segmentDistances.push(distance);
    totalDistance += distance;
  }
  if (totalDistance === 0) return [];

  const count = Math.min(MAX_QUERY_SAMPLES, Math.max(2, Math.ceil(totalDistance / 500)));
  const interval = totalDistance / (count - 1);
  const samples = [];
  let segmentIndex = 0;
  let distanceBeforeSegment = 0;

  for (let sampleIndex = 0; sampleIndex < count; sampleIndex += 1) {
    const distanceAlongMeters = sampleIndex === count - 1
      ? totalDistance
      : sampleIndex * interval;
    while (
      segmentIndex < segmentDistances.length - 1 &&
      distanceBeforeSegment + segmentDistances[segmentIndex] < distanceAlongMeters
    ) {
      distanceBeforeSegment += segmentDistances[segmentIndex];
      segmentIndex += 1;
    }

    const segmentLength = segmentDistances[segmentIndex];
    const fraction = segmentLength > 0
      ? Math.min(1, (distanceAlongMeters - distanceBeforeSegment) / segmentLength)
      : 0;
    const start = coordinates[segmentIndex];
    const end = coordinates[segmentIndex + 1];
    samples.push({
      coordinate: [
        start[0] + (end[0] - start[0]) * fraction,
        start[1] + (end[1] - start[1]) * fraction,
      ],
      distanceAlongMeters,
    });
  }
  return samples;
}

export function buildRoadSafetyQuery(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    throw new Error('Géométrie de route invalide pour la recherche de sécurité routière.');
  }
  const samples = routeSamples(coordinates);
  const spacing = samples.length > 1
    ? samples[samples.length - 1].distanceAlongMeters / (samples.length - 1)
    : 0;
  const cameraRadius = Math.max(500, Math.ceil(spacing / 2 + 75));
  const roadRadius = Math.min(250, Math.max(80, Math.ceil(spacing / 2 + 25)));
  const selectors = samples.flatMap(({ coordinate: [longitude, latitude] }) => {
    const point = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
    return [
      `node(around:${cameraRadius},${point})["highway"="speed_camera"];`,
      `way(around:${roadRadius},${point})["highway"]["maxspeed"];`,
      `way(around:${roadRadius},${point})["highway"~"^(motorway|motorway_link)$"];`,
    ];
  });
  return `[out:json][timeout:45];(${selectors.join('')});out body geom;`;
}

export function parseMaxSpeed(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const match = String(value).trim().match(/^(\d+(?:[.,]\d+)?)\s*(mph|km\/h|kph)?$/i);
  if (!match) return null;
  const valueKmh = Number(match[1].replace(',', '.')) * (
    match[2]?.toLowerCase() === 'mph' ? 1.609344 : 1
  );
  return Number.isFinite(valueKmh) && valueKmh > 0 && valueKmh <= 250
    ? Math.round(valueKmh)
    : null;
}

async function fetchOverpassJson(query, signal) {
  let lastError = null;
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
        lastError = new Error('OpenStreetMap a renvoyé des données de sécurité invalides.');
        continue;
      }
      return data.elements;
    } catch (requestError) {
      if (signal?.aborted) throw requestError;
      lastError = requestError;
    }
  }
  throw new Error(lastError?.message ?? 'Tous les serveurs OpenStreetMap sont indisponibles.');
}

export function nearestRoadInfo(point, ways, maximumDistance = MAX_MATCH_DISTANCE_METERS) {
  let nearest = null;
  for (const way of ways) {
    const geometry = way.geometry ?? [];
    for (let index = 1; index < geometry.length; index += 1) {
      const distance = pointToSegmentDistanceMeters(
        point,
        [geometry[index - 1].lon, geometry[index - 1].lat],
        [geometry[index].lon, geometry[index].lat],
      );
      if (distance <= maximumDistance && (!nearest || distance < nearest.distanceMeters)) {
        nearest = {
          highway: way.tags.highway,
          speedLimitKmh: parseMaxSpeed(way.tags.maxspeed),
          distanceMeters: distance,
        };
      }
    }
  }
  return nearest;
}

function projectCameraToRoute(camera, coordinates) {
  let best = null;
  let distanceBeforeSegment = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1];
    const end = coordinates[index];
    const latitudeScale = Math.cos(camera.lat * Math.PI / 180);
    const dx = (end[0] - start[0]) * latitudeScale;
    const dy = end[1] - start[1];
    const px = (camera.lon - start[0]) * latitudeScale;
    const py = camera.lat - start[1];
    const squaredLength = dx * dx + dy * dy;
    const fraction = squaredLength === 0
      ? 0
      : Math.max(0, Math.min(1, (px * dx + py * dy) / squaredLength));
    const projected = [
      start[0] + (end[0] - start[0]) * fraction,
      start[1] + (end[1] - start[1]) * fraction,
    ];
    const distanceMeters = haversineMeters([camera.lon, camera.lat], projected);
    if (!best || distanceMeters < best.distanceMeters) {
      best = {
        distanceMeters,
        distanceAlongMeters: distanceBeforeSegment +
          haversineMeters(start, end) * fraction,
        routeIndex: index - 1,
      };
    }
    distanceBeforeSegment += haversineMeters(start, end);
  }
  return best;
}

export function analyzeRoadSafety(coordinates, elements) {
  if (!Array.isArray(coordinates) || coordinates.length < 2 || !Array.isArray(elements)) {
    throw new Error('Données de route invalides pour analyser les limitations et radars.');
  }
  const ways = elements.filter((element) => (
    element.type === 'way' &&
    element.tags?.highway &&
    Array.isArray(element.geometry) &&
    (element.tags.maxspeed || /^(motorway|motorway_link)$/.test(element.tags.highway))
  ));
  const zones = routeSamples(coordinates).map((sample) => ({
    ...sample,
    ...nearestRoadInfo(sample.coordinate, ways),
  }));
  const cameras = elements
    .filter((element) => (
      element.type === 'node' &&
      element.tags?.highway === 'speed_camera' &&
      Number.isFinite(element.lon) &&
      Number.isFinite(element.lat)
    ))
    .map((element) => {
      const projection = projectCameraToRoute(element, coordinates);
      return projection && projection.distanceMeters <= 45
        ? {
          id: element.id,
          longitude: element.lon,
          latitude: element.lat,
          distanceAlongMeters: projection.distanceAlongMeters,
          routeIndex: projection.routeIndex,
        }
        : null;
    })
    .filter(Boolean);

  return { zones, cameras };
}

export async function fetchRoadSafetyData(coordinates, { signal } = {}) {
  const elements = await fetchOverpassJson(buildRoadSafetyQuery(coordinates), signal);
  return { savedAt: Date.now(), elements };
}

export function estimateDurationWithMotorwaySpeed(
  routeDurationSeconds,
  zones,
  motorwaySpeedKmh,
) {
  if (
    !Number.isFinite(routeDurationSeconds) ||
    !Array.isArray(zones) ||
    !Number.isFinite(motorwaySpeedKmh) ||
    motorwaySpeedKmh <= 0
  ) {
    throw new Error('Données de durée ou vitesse autoroutière invalides.');
  }
  let adjustmentSeconds = 0;
  for (let index = 0; index < zones.length - 1; index += 1) {
    const zone = zones[index];
    if (!['motorway', 'motorway_link'].includes(zone.highway)) continue;
    const next = zones[index + 1];
    const distanceMeters = Math.max(0, next.distanceAlongMeters - zone.distanceAlongMeters);
    const baselineSpeedKmh = zone.speedLimitKmh ?? (
      zone.highway === 'motorway_link' ? 70 : 120
    );
    adjustmentSeconds += distanceMeters * 3.6 * (
      1 / motorwaySpeedKmh - 1 / baselineSpeedKmh
    );
  }
  return Math.max(0, routeDurationSeconds + adjustmentSeconds);
}
