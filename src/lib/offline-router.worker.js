import { createOpfsTarTileSourceFactory, createRoutingEngine } from 'valhalla-wasm';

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
    self.postMessage(await route(event.data));
  } catch (error) {
    self.postMessage({ success: false, error: error.message || String(error) });
  }
});
