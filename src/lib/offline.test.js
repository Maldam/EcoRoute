import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  combineOfflineRouteSegments,
  createOfflineRoute,
  getOfflineRoutingStatus,
} from './offline.js';

afterEach(() => vi.unstubAllGlobals());

function stubOfflineFiles(files) {
  vi.stubGlobal('navigator', {
    storage: {
      getDirectory: async () => ({
        getDirectoryHandle: async () => ({
          getFileHandle: async (name) => {
            if (!(name in files)) {
              throw Object.assign(new Error('File not found'), { name: 'NotFoundError' });
            }
            return {
              getFile: async () => ({
                size: files[name].length,
                text: async () => files[name],
              }),
            };
          },
        }),
      }),
    },
  });
}

describe('createOfflineRoute', () => {
  it('combines sequential offline route segments without duplicating waypoints', () => {
    const result = combineOfflineRouteSegments([
      {
        success: true,
        geometry: { type: 'LineString', coordinates: [[4, 50], [4.1, 50.1]] },
        summary: { distance: 10, time: 100 },
        instructions: [{ text: 'First leg', distance: 5 }],
      },
      {
        success: true,
        geometry: { type: 'LineString', coordinates: [[4.1, 50.1], [4.2, 50.2]] },
        summary: { distance: 20, time: 200 },
        instructions: [{ text: 'Second leg', distance: 10 }],
      },
    ]);

    expect(result.geometry.coordinates).toEqual([[4, 50], [4.1, 50.1], [4.2, 50.2]]);
    expect(result.summary).toEqual({ distance: 30, time: 300 });
    expect(result.instructions.map(({ text }) => text)).toEqual(['First leg', 'Second leg']);
  });

  it('converts Valhalla miles to the metre-based route format used by the app', () => {
    const route = createOfflineRoute({
      success: true,
      geometry: { type: 'LineString', coordinates: [[4, 50], [4.1, 50.1]] },
      summary: { distance: 10, time: 600 },
      instructions: [{ text: 'Turn right', distance: 0.5 }],
    });

    expect(route.distance).toBeCloseTo(16093.44);
    expect(route.duration).toBe(600);
    expect(route.raw.legs[0].steps[0]).toEqual({
      distance: 804.672,
      maneuver: { instruction: 'Turn right' },
    });
    expect(route.source).toBe('offline');
  });

  it('rejects unsuccessful or malformed worker responses', () => {
    expect(() => createOfflineRoute({ success: false })).toThrow(
      'Le moteur hors ligne a renvoyé un itinéraire invalide.',
    );
  });

  it('recognizes an old installed pack and marks it as needing the multimodal update', async () => {
    stubOfflineFiles({ 'BE_routing.tar': 'routing', 'BE.pmtiles': 'map' });

    await expect(getOfflineRoutingStatus()).resolves.toMatchObject({
      supported: true,
      installed: true,
      currentVersion: false,
    });
  });

  it('recognizes the current offline pack version', async () => {
    stubOfflineFiles({
      'BE_routing.tar': 'routing',
      'BE.pmtiles': 'map',
      'pack-version': '2',
    });

    await expect(getOfflineRoutingStatus()).resolves.toMatchObject({
      supported: true,
      installed: true,
      currentVersion: true,
    });
  });
});
