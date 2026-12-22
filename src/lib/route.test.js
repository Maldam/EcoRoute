import { describe, expect, it } from 'vitest';
import {
  countComplexTurns,
  formatDistance,
  formatDuration,
  haversineMeters,
  remainingRouteProgress,
  remainingRouteCoordinates,
  sampleRouteCoordinates,
} from './route.js';

describe('route helpers', () => {
  it('formats metric distances and durations', () => {
    expect(formatDistance(750)).toBe('750 m');
    expect(formatDistance(12500)).toBe('12.5 km');
    expect(formatDuration(3660)).toBe('1 h 1 min');
  });

  it('counts left turns in route steps', () => {
    const route = {
      legs: [{
        steps: [
          { maneuver: { type: 'turn', modifier: 'left' } },
          { maneuver: { type: 'turn', modifier: 'right' } },
          { maneuver: { type: 'roundabout', modifier: 'left' } },
        ],
      }],
    };
    expect(countComplexTurns(route)).toBe(1);
  });

  it('computes a positive haversine distance', () => {
    expect(haversineMeters([4.3528, 50.8467], [4.3528, 50.9467])).toBeGreaterThan(10000);
  });

  it('returns only the untravelled route from the nearest point', () => {
    const route = { geometry: { coordinates: [[0, 0], [1, 0], [2, 0], [3, 0]] } };
    const remaining = remainingRouteCoordinates(route, [1.5, 0]);

    expect(remaining.index).toBe(1);
    expect(remaining.coordinates).toEqual([[1.5, 0], [2, 0], [3, 0]]);
  });

  it('does not move the route progress backwards', () => {
    const route = { geometry: { coordinates: [[0, 0], [1, 0], [2, 0], [3, 0]] } };
    const remaining = remainingRouteCoordinates(route, [0.5, 0], 2);

    expect(remaining.index).toBe(2);
    expect(remaining.coordinates[0][0]).toBe(2);
  });

  it('calculates the untravelled fraction from the projected position', () => {
    const route = { geometry: { coordinates: [[0, 0], [1, 0], [2, 0]] } };
    const progress = remainingRouteProgress(route, [1, 0]);

    expect(progress.remainingFraction).toBeCloseTo(0.5);
  });

  it('samples a route at regular distances and includes both endpoints', () => {
    const samples = sampleRouteCoordinates([[4, 50], [4.1, 50]], 500, 10);

    expect(samples).toHaveLength(10);
    expect(samples[0].coordinate).toEqual([4, 50]);
    expect(samples.at(-1).coordinate).toEqual([4.1, 50]);
  });
});
