import { describe, expect, it } from 'vitest';
import {
  buildValhallaRequest,
  normalizeValhallaRoute,
} from './directions.js';

describe('Valhalla directions helpers', () => {
  it('builds a bicycle or pedestrian request from GeoJSON coordinate order', () => {
    expect(buildValhallaRequest([[4.35, 50.85], [4.36, 50.86]], 'bicycle')).toEqual({
      locations: [{ lon: 4.35, lat: 50.85 }, { lon: 4.36, lat: 50.86 }],
      costing: 'bicycle',
      units: 'kilometers',
      directions_options: { language: 'fr-FR' },
    });
    expect(() => buildValhallaRequest([[4, 50], [4.1, 50]], 'auto')).toThrow(
      'Mode de déplacement Valhalla invalide.',
    );
  });

  it('can ask Valhalla to favor bicycle-friendly roads', () => {
    expect(buildValhallaRequest(
      [[4.35, 50.85], [4.36, 50.86]],
      'bicycle',
      { preferCyclingInfrastructure: true },
    ).costing_options).toEqual({ bicycle: { use_roads: 0.15 } });
    expect(buildValhallaRequest(
      [[4.35, 50.85], [4.36, 50.86]],
      'bicycle',
      { preferCyclingInfrastructure: false },
    )).not.toHaveProperty('costing_options');
  });

  it('normalizes multi-leg Valhalla geometry, distances and instructions', () => {
    const route = normalizeValhallaRoute({
      trip: {
        summary: { length: 1.5, time: 600 },
        legs: [
          { shape: '????', maneuvers: [{ instruction: 'Continuez', length: 0.5 }] },
          { shape: '????', maneuvers: [{ instruction: 'Tournez à gauche', length: 1 }] },
        ],
      },
    });

    expect(route.distance).toBe(1500);
    expect(route.duration).toBe(600);
    expect(route.raw.legs).toHaveLength(2);
    expect(route.raw.legs[1].steps[0].maneuver.instruction).toBe('Tournez à gauche');
    expect(route.raw.geometry.coordinates).toEqual([[0, 0], [0, 0], [0, 0]]);
  });
});
