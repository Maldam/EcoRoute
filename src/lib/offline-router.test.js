import { describe, expect, it } from 'vitest';
import { createRoutingEngine } from 'valhalla-wasm';

describe('offline route profiles', () => {
  it('passes bicycle, pedestrian and default car costings to Valhalla', async () => {
    const requests = [];
    class FakeValhallaRouter {
      route(request) {
        requests.push(JSON.parse(request));
        return JSON.stringify({
          trip: {
            summary: { length: 1, time: 60 },
            legs: [{ shape: '????', maneuvers: [] }],
          },
        });
      }
    }

    const route = createRoutingEngine({
      initModule: async () => ({
        FS: { mkdir() {} },
        ValhallaRouter: FakeValhallaRouter,
      }),
      tileSourceFactory: async () => null,
    });
    const request = {
      start: [4, 50],
      end: [4.1, 50.1],
      regions: ['BE'],
    };

    await route({ ...request, costing: 'bicycle' });
    await route({ ...request, costing: 'pedestrian' });
    await route(request);

    expect(requests.map(({ costing }) => costing)).toEqual([
      'bicycle',
      'pedestrian',
      'auto',
    ]);
  });
});
