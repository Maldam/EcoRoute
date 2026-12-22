import { describe, expect, it } from 'vitest';
import {
  formatPhotonFeature,
  mergeAddressCache,
  searchCachedAddresses,
} from './geocoding.js';

describe('address search helpers', () => {
  it('formats house-number results in street-first order', () => {
    expect(formatPhotonFeature({
      properties: {
        housenumber: '16',
        street: 'Rue de la Loi',
        postcode: '1000',
        city: 'Bruxelles',
      },
      geometry: { coordinates: [4.367, 50.846] },
    })).toEqual({
      label: 'Rue de la Loi 16, 1000, Bruxelles',
      longitude: 4.367,
      latitude: 50.846,
    });
  });

  it('keeps recent geocoding results available for offline address searches', () => {
    const cache = mergeAddressCache([], [
      { label: 'Rue de la Loi 16, 1000, Bruxelles', longitude: 4.367, latitude: 50.846 },
      { label: 'Rue de la Loi 18, 1000, Bruxelles', longitude: 4.368, latitude: 50.846 },
    ]);

    expect(searchCachedAddresses('loi 16 Bruxelles', cache)).toEqual([
      { label: 'Rue de la Loi 16, 1000, Bruxelles', longitude: 4.367, latitude: 50.846 },
    ]);
  });

  it('includes saved places and removes duplicate coordinates from cached results', () => {
    const results = searchCachedAddresses(
      'maison',
      [{ label: 'Maison, Rue du Parc', longitude: 4, latitude: 50 }],
      [{ name: 'Maison', label: 'Maison, Rue du Parc', longitude: 4, latitude: 50 }],
    );

    expect(results).toHaveLength(1);
    expect(results[0].label).toBe('Maison, Rue du Parc');
  });

  it('matches cached addresses without requiring accent marks', () => {
    expect(searchCachedAddresses('liege 15', [
      { label: 'Rue des Guillemins 15, 4000 Liège', longitude: 5.57, latitude: 50.63 },
    ])).toHaveLength(1);
  });
});
