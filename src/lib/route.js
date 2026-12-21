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
