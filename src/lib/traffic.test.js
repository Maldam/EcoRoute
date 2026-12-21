import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchTomTomRoutes,
  formatTrafficAge,
  incidentsNearRoute,
  normalizeTomTomRoute,
  readTrafficCache,
  saveTrafficCache,
  splitIncidentBounds,
} from './traffic.js';

afterEach(() => vi.unstubAllGlobals());

describe('traffic helpers', () => {
  it('requests current-traffic routes and normalizes TomTom coordinates', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        routes: [{
          summary: { lengthInMeters: 1000, travelTimeInSeconds: 100 },
          legs: [{
            points: [
              { latitude: 50, longitude: 4 },
              { latitude: 51, longitude: 5 },
            ],
          }],
        }],
      }),
    }));

    const routes = await fetchTomTomRoutes(
      [4, 50],
      { longitude: 5, latitude: 51 },
      { apiKey: 'test-key', mode: 'fast', via: [[4.5, 50.5]] },
    );
    const requestUrl = new URL(fetch.mock.calls[0][0]);

    expect(requestUrl.pathname).toContain('/calculateRoute/50,4:50.5,4.5:51,5/json');
    expect(requestUrl.searchParams.get('traffic')).toBe('true');
    expect(requestUrl.searchParams.get('departAt')).toBe('now');
    expect(routes[0].raw.geometry.coordinates).toEqual([[4, 50], [5, 51]]);
  });

  it('converts TomTom route points and marks delayed traffic sections', () => {
    const route = normalizeTomTomRoute({
      summary: {
        lengthInMeters: 1200,
        travelTimeInSeconds: 180,
        trafficDelayInSeconds: 30,
      },
      legs: [{
        points: [
          { latitude: 50, longitude: 4 },
          { latitude: 50.01, longitude: 4.01 },
          { latitude: 50.02, longitude: 4.02 },
        ],
        sections: [{
          sectionType: 'TRAFFIC',
          startPointIndex: 1,
          endPointIndex: 2,
          delayInSeconds: 30,
        }],
      }],
      guidance: {
        instructions: [{ message: 'Tournez à gauche', routeOffsetInMeters: 500 }],
      },
    });

    expect(route.raw.geometry.coordinates).toEqual([
      [4, 50],
      [4.01, 50.01],
      [4.02, 50.02],
    ]);
    expect(route.trafficDelaySeconds).toBe(30);
    expect(route.trafficSections).toEqual([{
      startIndex: 1,
      endIndex: 2,
      delayInSeconds: 30,
      magnitudeOfDelay: 0,
      category: '',
    }]);
    expect(route.complexTurns).toBe(1);
  });

  it('splits incident requests to stay below the provider bounding-box limit', () => {
    const boxes = splitIncidentBounds([2.5, 49.5, 6.4, 51.5]);
    const area = ([minLon, minLat, maxLon, maxLat]) => (
      (maxLon - minLon) * 111.32 *
      Math.cos(((minLat + maxLat) / 2) * Math.PI / 180) *
      (maxLat - minLat) * 111.32
    );

    expect(boxes.length).toBeGreaterThan(1);
    expect(boxes.every((box) => area(box) <= 9000)).toBe(true);
  });

  it('rejects incident requests that would require too many bounding boxes', () => {
    expect(() => splitIncidentBounds([-180, -80, 180, 80])).toThrow(
      'La zone de circulation est trop vaste pour interroger TomTom.',
    );
  });

  it('filters stored incidents to those close to the selected route', () => {
    const route = { type: 'LineString', coordinates: [[0, 0], [1, 0]] };
    const features = [
      { geometry: { type: 'Point', coordinates: [0.5, 0.005] }, properties: {} },
      { geometry: { type: 'Point', coordinates: [0.5, 0.05] }, properties: {} },
    ];

    expect(incidentsNearRoute(features, route, 1000)).toEqual([features[0]]);
  });

  it('shows the age of saved traffic data in minutes, hours, and days', () => {
    const now = 3 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000 + 5 * 60 * 1000;

    expect(formatTrafficAge(now - 12 * 60 * 1000, now)).toBe('il y a 12 min');
    expect(formatTrafficAge(now - 2 * 60 * 60 * 1000 - 5 * 60 * 1000, now)).toBe('il y a 2 h 5 min');
    expect(formatTrafficAge(now - 24 * 60 * 60 * 1000 - 60 * 60 * 1000, now)).toBe('il y a 1 j 1 h');
  });

  it('persists and reads the last traffic snapshot locally', () => {
    const values = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    });
    const snapshot = {
      savedAt: 123,
      features: [{ geometry: { type: 'Point', coordinates: [4, 50] }, properties: {} }],
    };

    saveTrafficCache(snapshot);

    expect(readTrafficCache()).toEqual(snapshot);
  });
});
