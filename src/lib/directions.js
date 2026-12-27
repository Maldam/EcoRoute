const VALHALLA_ROUTE_URL = 'https://valhalla1.openstreetmap.de/route';
const VALID_COSTINGS = new Set(['bicycle', 'pedestrian']);

export function buildValhallaRequest(
  waypoints,
  costing,
  { preferCyclingInfrastructure = false } = {},
) {
  if (!VALID_COSTINGS.has(costing)) {
    throw new Error('Mode de déplacement Valhalla invalide.');
  }
  if (
    !Array.isArray(waypoints) ||
    waypoints.length < 2 ||
    waypoints.some((point) => (
      !Array.isArray(point) ||
      !Number.isFinite(point[0]) ||
      !Number.isFinite(point[1])
    ))
  ) {
    throw new Error('Points de passage invalides pour le calcul de l’itinéraire.');
  }
  const request = {
    locations: waypoints.map(([lon, lat]) => ({ lon, lat })),
    costing,
    units: 'kilometers',
    directions_options: { language: 'fr-FR' },
  };
  if (costing === 'bicycle' && preferCyclingInfrastructure) {
    request.costing_options = { bicycle: { use_roads: 0.15 } };
  }
  return request;
}

function decodePolyline6(encoded) {
  const coordinates = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    latitude += (result & 1) ? ~(result >> 1) : (result >> 1);

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    longitude += (result & 1) ? ~(result >> 1) : (result >> 1);
    coordinates.push([longitude / 1e6, latitude / 1e6]);
  }
  return coordinates;
}

export function normalizeValhallaRoute(data) {
  const trip = data?.trip;
  if (
    !Array.isArray(trip?.legs) ||
    trip.legs.length === 0 ||
    !Number.isFinite(trip.summary?.length) ||
    !Number.isFinite(trip.summary?.time)
  ) {
    throw new Error('Le service de routage a renvoyé un itinéraire incomplet.');
  }

  const coordinates = [];
  const legs = trip.legs.map((leg) => {
    if (typeof leg.shape !== 'string' || !Array.isArray(leg.maneuvers)) {
      throw new Error('Le service de routage a renvoyé une géométrie invalide.');
    }
    const legCoordinates = decodePolyline6(leg.shape);
    if (legCoordinates.length < 2) {
      throw new Error('Le service de routage a renvoyé une géométrie invalide.');
    }
    coordinates.push(
      ...(coordinates.length ? legCoordinates.slice(1) : legCoordinates),
    );
    return {
      steps: leg.maneuvers.map((maneuver) => ({
        distance: maneuver.length * 1000,
        name: maneuver.street_names?.[0] ?? '',
        maneuver: {
          instruction: maneuver.instruction ?? 'Continuez tout droit',
        },
      })),
    };
  });

  return {
    id: 'valhalla-route',
    source: 'valhalla',
    distance: trip.summary.length * 1000,
    duration: trip.summary.time,
    complexTurns: 0,
    raw: {
      geometry: { type: 'LineString', coordinates },
      legs,
    },
  };
}

export async function fetchValhallaRoute(
  waypoints,
  costing,
  { signal, preferCyclingInfrastructure = false } = {},
) {
  const response = await fetch(VALHALLA_ROUTE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildValhallaRequest(waypoints, costing, {
      preferCyclingInfrastructure,
    })),
    signal,
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Le service de routage a renvoyé une réponse illisible (${response.status}).`);
  }
  if (!response.ok || data.error || data.error_code) {
    throw new Error(data.error ?? `Service de routage indisponible (${response.status}).`);
  }
  return normalizeValhallaRoute(data);
}
