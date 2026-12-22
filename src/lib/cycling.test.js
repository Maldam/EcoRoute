import { describe, expect, it } from 'vitest';
import {
  analyzeCyclingInfrastructure,
  buildCyclingNetworkQuery,
} from './cycling.js';

describe('cycling infrastructure', () => {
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
});
