import { describe, expect, it } from 'vitest';
import { combineOfflineRouteSegments, createOfflineRoute } from './offline.js';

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
});
