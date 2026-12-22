import { describe, expect, it } from 'vitest';
import {
  buildPhotonSearchUrl,
  extractHouseNumber,
  formatPhotonFeature,
  formatPhotonResults,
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

  it('does not repeat a Photon name that already contains the full street address', () => {
    expect(formatPhotonFeature({
      properties: {
        name: 'Rue de la Loi 16',
        housenumber: '16',
        street: 'Rue de la Loi',
        postcode: '1000',
        city: 'Bruxelles',
      },
      geometry: { coordinates: [4.367, 50.846] },
    }).label).toBe('Rue de la Loi 16, 1000, Bruxelles');
  });

  it('does not repeat a named street when Photon omits its street property', () => {
    expect(formatPhotonFeature({
      properties: {
        name: 'Route de Beaumont',
        postcode: '7022',
        city: 'Mons',
      },
      geometry: { coordinates: [4.024, 50.394] },
    }).label).toBe('Route de Beaumont, 7022, Mons');
  });

  it.each([
    ['Rue de la Loi 16, Bruxelles', '16'],
    ['16 Rue de la Loi, Bruxelles', '16'],
    ['Rue de la Loi, 16, 1000 Bruxelles', '16'],
    ['Rue de la Loi 16 bis, 1000 Bruxelles', '16bis'],
  ])('detects house number in "%s"', (query, expected) => {
    expect(extractHouseNumber(query)).toBe(expected);
  });

  it('asks Photon for more house-layer results and excludes inexact house numbers', () => {
    const url = new URL(buildPhotonSearchUrl('Rue de la Loi 16, Bruxelles'));
    expect(url.searchParams.get('layer')).toBe('house');
    expect(url.searchParams.get('limit')).toBe('20');

    const features = ['18', undefined, '16'].map((housenumber, index) => ({
      properties: {
        housenumber,
        street: 'Rue de la Loi',
        postcode: '1000',
        city: 'Bruxelles',
      },
      geometry: { coordinates: [4.36 + index / 100, 50.846] },
    }));
    expect(formatPhotonResults(features, 'Rue de la Loi 16, Bruxelles')).toEqual([
      { label: 'Rue de la Loi 16, 1000, Bruxelles', longitude: 4.38, latitude: 50.846 },
    ]);
    expect(formatPhotonResults(features.slice(0, 2), 'Rue de la Loi 16, Bruxelles')).toEqual([]);
  });

  it('keeps recent geocoding results available for offline address searches', () => {
    const cache = mergeAddressCache([], [
      { label: 'Rue de la Loi 16, 1000, Bruxelles', longitude: 4.367, latitude: 50.846 },
      { label: 'Rue de la Loi 18, 1000, Bruxelles', longitude: 4.368, latitude: 50.846 },
      { label: 'Rue de la Loi 116, 1000, Bruxelles', longitude: 4.369, latitude: 50.846 },
    ]);

    expect(searchCachedAddresses('Rue de la Loi 16', cache)).toEqual([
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
