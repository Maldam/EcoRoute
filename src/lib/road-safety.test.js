import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeRoadSafety,
  buildRoadSafetyQuery,
  estimateDurationWithMotorwaySpeed,
  fetchRoadSafetyData,
  parseMaxSpeed,
} from './road-safety.js';

afterEach(() => vi.unstubAllGlobals());

describe('road safety helpers', () => {
  it('parses numeric speed limits and ignores conditional values', () => {
    expect(parseMaxSpeed('90')).toBe(90);
    expect(parseMaxSpeed('50 mph')).toBe(80);
    expect(parseMaxSpeed('BE:urban')).toBeNull();
    expect(parseMaxSpeed('30;50')).toBeNull();
  });

  it('builds a query for fixed speed cameras and tagged road speeds', () => {
    const query = buildRoadSafetyQuery([[4, 50], [4.1, 50.1]]);

    expect(query).toContain('"highway"="speed_camera"');
    expect(query).toContain('B17');
    expect(query).toContain('"maxspeed"');
    expect(query).toContain('motorway_link');
  });

  it('matches nearby camera and speed-limit data to the planned route', () => {
    const route = [[4, 50], [4.01, 50]];
    const data = analyzeRoadSafety(route, [
      {
        type: 'way',
        tags: { highway: 'motorway', maxspeed: '120' },
        geometry: [{ lon: 4, lat: 50 }, { lon: 4.01, lat: 50 }],
      },
      {
        type: 'node',
        id: 12,
        lon: 4.005,
        lat: 50.0001,
        tags: { highway: 'speed_camera' },
      },
      {
        type: 'node',
        id: 13,
        lon: 4.005,
        lat: 50.01,
        tags: { highway: 'speed_camera' },
      },
      {
        type: 'node',
        id: 14,
        lon: 4.005,
        lat: 50.0001,
        tags: { traffic_sign: 'BE:B17' },
      },
      {
        type: 'node',
        id: 15,
        lon: 4.005,
        lat: 50.01,
        tags: { traffic_sign: 'BE:B17' },
      },
    ]);

    expect(data.zones.every((zone) => zone.highway === 'motorway')).toBe(true);
    expect(data.zones[0].speedLimitKmh).toBe(120);
    expect(data.cameras.map((camera) => camera.id)).toEqual([12]);
    expect(data.prioritySigns.map((sign) => sign.id)).toEqual([14]);
  });

  it('adjusts the estimated route duration for the selected motorway speed', () => {
    const zones = [
      { distanceAlongMeters: 0, highway: 'motorway', speedLimitKmh: 120 },
      { distanceAlongMeters: 100000, highway: 'residential', speedLimitKmh: 50 },
    ];

    expect(estimateDurationWithMotorwaySpeed(3000, zones, 90)).toBeCloseTo(4000);
    expect(estimateDurationWithMotorwaySpeed(3000, zones, 120)).toBe(3000);
  });

  it('tries another Overpass server when the primary is unavailable', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 502 })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ elements: [] }) });
    vi.stubGlobal('fetch', fetch);

    const snapshot = await fetchRoadSafetyData([[4, 50], [4.01, 50]]);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toContain('overpass.openstreetmap.fr');
    expect(snapshot.elements).toEqual([]);
  });

  it('tries another Overpass server when a server returns non-JSON content', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => { throw new SyntaxError('Unexpected token <'); },
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ elements: [] }) });
    vi.stubGlobal('fetch', fetch);

    const snapshot = await fetchRoadSafetyData([[4, 50], [4.01, 50]]);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(snapshot.elements).toEqual([]);
  });
});
