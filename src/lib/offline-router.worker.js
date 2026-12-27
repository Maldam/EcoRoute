import { createOpfsTarTileSourceFactory, createRoutingEngine } from 'valhalla-wasm';
import { combineOfflineRouteSegments } from './offline.js';

const BASE_URL = import.meta.env.BASE_URL;
self.global = self;
importScripts(new URL(`${BASE_URL}valhalla.js`, self.location.origin).href);

const route = createRoutingEngine({
  initModule: () => self.ValhallaModule({
    locateFile: (path) => new URL(`${BASE_URL}${path}`, self.location.origin).href,
    print: (text) => console.log(`[EcoRoute offline] ${text}`),
    printErr: (text) => console.warn(`[EcoRoute offline] ${text}`),
  }),
  tileSourceFactory: createOpfsTarTileSourceFactory('offline_maps'),
  onProgress: (progress) => self.postMessage({ progress }),
});

self.addEventListener('message', async (event) => {
  try {
    const costing = event.data.costing ?? 'auto';
    if (!['auto', 'bicycle', 'pedestrian'].includes(costing)) {
      throw new Error('Mode de déplacement hors ligne invalide.');
    }
    const waypoints = event.data.waypoints ?? [event.data.start, event.data.end];
    const segments = [];
    for (let index = 0; index < waypoints.length - 1; index += 1) {
      segments.push(await route({
        start: waypoints[index],
        end: waypoints[index + 1],
        regions: event.data.regions,
        costing,
        costingOptions: event.data.costingOptions,
      }));
    }
    self.postMessage(combineOfflineRouteSegments(segments));
  } catch (error) {
    self.postMessage({ success: false, error: error.message || String(error) });
  }
});
