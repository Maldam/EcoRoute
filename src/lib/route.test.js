import { describe, expect, it } from 'vitest';
import { countComplexTurns, formatDistance, formatDuration, haversineMeters } from './route.js';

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
});
