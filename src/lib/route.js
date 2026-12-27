export function haversineMeters(a, b) {
  const earthRadius = 6371000;
  const lat1 = a[1] * Math.PI / 180;
  const lat2 = b[1] * Math.PI / 180;
  const deltaLat = (b[1] - a[1]) * Math.PI / 180;
  const deltaLng = (b[0] - a[0]) * Math.PI / 180;
  const value =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export function sampleRouteCoordinates(
  coordinates,
  sampleSpacingMeters = 500,
  maximumSamples = 180,
) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return [];
  if (
    !Number.isFinite(sampleSpacingMeters) ||
    sampleSpacingMeters <= 0 ||
    !Number.isInteger(maximumSamples) ||
    maximumSamples < 2
  ) {
    throw new Error('Paramètres invalides pour échantillonner le trajet.');
  }

  const segmentDistances = [];
  let totalDistance = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const distance = haversineMeters(coordinates[index - 1], coordinates[index]);
    segmentDistances.push(distance);
    totalDistance += distance;
  }
  if (totalDistance === 0) return [];

  const count = Math.min(
    maximumSamples,
    Math.max(2, Math.ceil(totalDistance / sampleSpacingMeters)),
  );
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

export function pointToSegmentDistanceMeters(point, start, end) {
  const [px, py] = point;
  const [ax, ay] = start;
  const [bx, by] = end;
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return haversineMeters([px, py], [ax, ay]);

  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return haversineMeters([px, py], [ax + t * dx, ay + t * dy]);
}

export function distanceFromRouteMeters(point, route) {
  const coordinates = route?.geometry?.coordinates ?? [];
  let minimum = Infinity;
  for (let index = 1; index < coordinates.length; index += 1) {
    minimum = Math.min(
      minimum,
      pointToSegmentDistanceMeters(point, coordinates[index - 1], coordinates[index]),
    );
  }
  return minimum;
}

export function remainingRouteCoordinates(route, point, minimumIndex = 0) {
  const coordinates = route?.geometry?.coordinates ?? [];
  if (coordinates.length < 2) return { coordinates, index: 0 };

  const searchStart = Math.max(0, Math.min(minimumIndex, coordinates.length - 2));
  const latitudeScale = Math.cos(point[1] * Math.PI / 180);
  let nearest = { index: searchStart, fraction: 0, distance: Infinity, coordinate: coordinates[searchStart] };

  for (let index = searchStart; index < coordinates.length - 1; index += 1) {
    const start = coordinates[index];
    const end = coordinates[index + 1];
    const dx = (end[0] - start[0]) * latitudeScale;
    const dy = end[1] - start[1];
    const px = (point[0] - start[0]) * latitudeScale;
    const py = point[1] - start[1];
    const lengthSquared = dx * dx + dy * dy;
    const fraction = lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSquared));
    const coordinate = [
      start[0] + (end[0] - start[0]) * fraction,
      start[1] + (end[1] - start[1]) * fraction,
    ];
    const distance = haversineMeters(point, coordinate);
    if (distance < nearest.distance) nearest = { index, fraction, distance, coordinate };
  }

  const remaining = [nearest.coordinate, ...coordinates.slice(nearest.index + 1)];
  return { coordinates: remaining, index: nearest.index };
}

export function polylineLengthMeters(coordinates) {
  let distance = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    distance += haversineMeters(coordinates[index - 1], coordinates[index]);
  }
  return distance;
}

export function remainingRouteProgress(route, point, minimumIndex = 0) {
  const remaining = remainingRouteCoordinates(route, point, minimumIndex);
  const routeDistance = polylineLengthMeters(route?.geometry?.coordinates ?? []);
  const remainingDistance = polylineLengthMeters(remaining.coordinates);
  return {
    ...remaining,
    remainingFraction: routeDistance > 0
      ? Math.min(1, remainingDistance / routeDistance)
      : 1,
  };
}

export function getNextRouteStep(route, travelledMeters = 0) {
  if (!Array.isArray(route?.legs) || !Number.isFinite(travelledMeters)) return null;

  let distanceAlongMeters = 0;
  let lastStep = null;
  let index = 0;
  for (const leg of route.legs) {
    for (const step of leg.steps ?? []) {
      const stepDistance = Number.isFinite(step.distance) ? Math.max(0, step.distance) : 0;
      if (index > 0 && distanceAlongMeters >= travelledMeters - 3) {
        return {
          step,
          distanceMeters: Math.max(0, distanceAlongMeters - travelledMeters),
        };
      }
      lastStep = {
        step,
        distanceMeters: Math.max(0, distanceAlongMeters + stepDistance - travelledMeters),
      };
      distanceAlongMeters += stepDistance;
      index += 1;
    }
  }
  return lastStep;
}

export function formatManeuverInstruction(step) {
  const instruction = step?.maneuver?.instruction;
  if (typeof instruction === 'string' && instruction.trim()) return instruction;

  const maneuver = step?.maneuver ?? {};
  const modifier = String(maneuver.modifier ?? '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const direction = {
    left: 'à gauche',
    slight_left: 'légèrement à gauche',
    sharp_left: 'franchement à gauche',
    right: 'à droite',
    slight_right: 'légèrement à droite',
    sharp_right: 'franchement à droite',
    straight: 'tout droit',
    uturn: 'faites demi-tour',
    uturn_left: 'faites demi-tour à gauche',
    uturn_right: 'faites demi-tour à droite',
  }[modifier] ?? '';
  const street = step?.name ? ` sur ${step.name}` : '';

  if (maneuver.type === 'arrive') return 'Vous êtes arrivé à destination';
  if (maneuver.type === 'roundabout') {
    return `Prenez le rond-point${direction ? ` ${direction}` : ''}${street}`;
  }
  if (maneuver.type === 'merge') return `Rejoignez${street || ' la voie indiquée'}`;
  if (maneuver.type === 'turn' || modifier) {
    return `Tournez ${direction || 'dans la direction indiquée'}${street}`;
  }
  if (maneuver.type === 'depart') return `Démarrez${street}`;
  return `Continuez${direction ? ` ${direction}` : ''}${street || ' tout droit'}`;
}

export function countComplexTurns(route) {
  if (!route?.legs) return 0;
  return route.legs.flatMap((leg) => leg.steps).filter((step) => {
    if (step.maneuver?.type !== 'turn' && step.maneuver?.type !== 'merge') return false;
    const modifier = step.maneuver.modifier ?? '';
    return modifier.includes('left') && !step.name?.toLower?.().includes('rond');
  }).length;
}

export function formatDuration(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

export function formatDistance(meters) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function enrichRoutes(rawRoutes) {
  return rawRoutes.map((route, index) => ({
    raw: route,
    id: `route-${index}`,
    distance: route.distance,
    duration: route.duration,
    complexTurns: countComplexTurns(route),
  }));
}
