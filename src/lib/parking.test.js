import { describe, expect, it } from 'vitest';
import {
  analyzeParkAndRideElements,
  buildParkAndRideQuery,
} from './parking.js';

describe('park-and-ride data', () => {
  it('queries public park-and-ride parking in the current map bounds', () => {
    const query = buildParkAndRideQuery({
      south: 50.8,
      west: 4.3,
      north: 50.9,
      east: 4.5,
    });

    expect(query).toContain('["parking"~"^(park_and_ride|park_ride)$"]');
    expect(query).toContain('P\\\\+R');
    expect(() => buildParkAndRideQuery({})).toThrow('Limites de carte invalides');
  });

  it('reports explicit free status and preserves transit conditions', () => {
    const results = analyzeParkAndRideElements([
      {
        type: 'node',
        id: 1,
        lat: 50.85,
        lon: 4.35,
        tags: { amenity: 'parking', parking: 'park_and_ride', name: 'P+R Delta', fee: 'no' },
      },
      {
        type: 'way',
        id: 2,
        center: { lat: 50.86, lon: 4.36 },
        tags: {
          amenity: 'parking',
          park_ride: 'yes',
          name: 'P+R Transit',
          'fee:conditional': 'no @ (public_transport ticket)',
        },
      },
      {
        type: 'node',
        id: 3,
        lat: 50.87,
        lon: 4.37,
        tags: { amenity: 'parking', parking: 'park_and_ride', name: 'P+R Private', access: 'private' },
      },
    ]);

    expect(results).toHaveLength(2);
    expect(results[0].freeWithTransit).toBe(true);
    expect(results[0].feeText).toContain('Gratuit');
    expect(results[1].freeWithTransit).toBe(true);
    expect(results[1].feeText).toContain('public_transport ticket');
  });

  it('does not claim unknown tariffs are free', () => {
    const [parking] = analyzeParkAndRideElements([{
      type: 'node',
      id: 4,
      lat: 50.87,
      lon: 4.37,
      tags: { amenity: 'parking', parking: 'park_and_ride', name: 'P+R Unknown' },
    }]);

    expect(parking.freeWithTransit).toBe(false);
    expect(parking.feeText).toContain('Tarif non renseigné');
  });
});
