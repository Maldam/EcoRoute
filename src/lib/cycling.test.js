import { describe, expect, it } from 'vitest';
import {
  analyzeCyclingArea,
  analyzeCyclingInfrastructure,
  buildCyclingAreaQuery,
  buildCyclingNetworkQuery,
} from './cycling.js';

describe('cycling infrastructure', () => {
  it('queries the visible map area for cycleways and bike routes', () => {
    const query = buildCyclingAreaQuery({
      south: 50.8,
      west: 4.3,
      north: 50.9,
      east: 4.5,
    });

    expect(query).toContain('way(around:2500,50.85000,4.40000)["highway"="cycleway"]');
    expect(query).toContain('way(around:2500,50.85000,4.40000)["highway"="path"]');
    expect(() => buildCyclingAreaQuery({})).toThrow('Limites de carte invalides');
  });

  it('queries bicycle routes and dedicated cycleways along the route', () => {
    const query = buildCyclingNetworkQuery([[4, 50], [4.01, 50]]);

    expect(query).toContain('"route"="bicycle"');
    expect(query).toContain('"highway"="cycleway"');
    expect(query).toContain('"cycleway"');
  });

  it('distinguishes RAVeL routes from dedicated cycleways near the route', () => {
    const result = analyzeCyclingInfrastructure([[4, 50], [4.01, 50]], [
      {
        type: 'way',
        id: 21,
        tags: { highway: 'cycleway', name: 'Piste rose' },
        geometry: [{ lon: 4.005, lat: 50.0001 }, { lon: 4.006, lat: 50.0001 }],
      },
      {
        type: 'relation',
        id: 31,
        tags: { route: 'bicycle', name: 'RAVeL 1' },
        members: [{
          type: 'way',
          ref: 22,
          geometry: [{ lon: 4.002, lat: 50 }, { lon: 4.003, lat: 50 }],
        }],
      },
      {
        type: 'way',
        id: 23,
        tags: { highway: 'cycleway' },
        geometry: [{ lon: 4.005, lat: 50.01 }, { lon: 4.006, lat: 50.01 }],
      },
    ]);

    expect(result.features.map(({ properties }) => properties.kind)).toEqual([
      'cycleway',
      'ravel',
    ]);
  });

  it('identifies bicycle routes in the visible area without requiring a calculated route', () => {
    const result = analyzeCyclingArea([
      {
        type: 'way',
        id: 21,
        tags: { highway: 'cycleway', name: 'Piste cyclable' },
        geometry: [{ lon: 4, lat: 50 }, { lon: 4.01, lat: 50 }],
      },
      {
        type: 'relation',
        id: 31,
        tags: { route: 'bicycle', name: 'RAVeL 1' },
        members: [{
          type: 'way',
          ref: 22,
          geometry: [{ lon: 4.02, lat: 50 }, { lon: 4.03, lat: 50 }],
        }],
      },
    ]);

    expect(result.features.map(({ properties }) => properties.kind)).toEqual([
      'cycleway',
      'ravel',
    ]);
  });

  it('limits visible-area overlays to keep map interaction responsive', () => {
    const result = analyzeCyclingArea(Array.from({ length: 301 }, (_, id) => ({
      type: 'way',
      id,
      tags: { highway: 'cycleway' },
      geometry: [{ lon: 4, lat: 50 }, { lon: 4.001, lat: 50 }],
    })));

    expect(result.features).toHaveLength(300);
    expect(result.truncated).toBe(true);
  });
});
