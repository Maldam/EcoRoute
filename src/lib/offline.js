import { FileSource, PMTiles, TileType } from 'pmtiles';

const OFFLINE_DIRECTORY = 'offline_maps';
const ROUTING_FILE = 'BE_routing.tar';
const BASEMAP_FILE = 'BE.pmtiles';
const PACK_VERSION_FILE = 'pack-version';
const PACK_VERSION = '2';
const MANIFEST_URL = `${import.meta.env.BASE_URL}offline-data/manifest.json`;

function resolvePackAsset(assetPath) {
  const manifestUrl = new URL(MANIFEST_URL, location.origin);
  const assetUrl = new URL(assetPath, manifestUrl);
  const allowedPath = `${import.meta.env.BASE_URL}offline-data/`;
  if (
    assetUrl.origin !== location.origin ||
    !assetUrl.pathname.startsWith(allowedPath)
  ) {
    throw new Error('Le manifeste pointe vers un fichier hors du paquet officiel.');
  }
  return assetUrl.href;
}

export function createOfflineRoute(result) {
  if (
    !result?.success ||
    result.geometry?.type !== 'LineString' ||
    result.geometry.coordinates?.length < 2 ||
    !Number.isFinite(result.summary?.distance) ||
    !Number.isFinite(result.summary?.time)
  ) {
    throw new Error('Le moteur hors ligne a renvoyé un itinéraire invalide.');
  }

  const raw = {
    geometry: result.geometry,
    legs: [{
      steps: (result.instructions ?? []).map((instruction) => ({
        distance: instruction.distance * 1609.344,
        maneuver: { instruction: instruction.text },
      })),
    }],
  };
  return {
    raw,
    id: 'offline-route',
    distance: result.summary.distance * 1609.344,
    duration: result.summary.time,
    complexTurns: 0,
    source: 'offline',
  };
}

export function combineOfflineRouteSegments(segments) {
  if (
    !Array.isArray(segments) ||
    segments.length === 0 ||
    segments.some((segment) => (
      !segment?.success ||
      segment.geometry?.type !== 'LineString' ||
      segment.geometry.coordinates?.length < 2 ||
      !Number.isFinite(segment.summary?.distance) ||
      !Number.isFinite(segment.summary?.time)
    ))
  ) {
    throw new Error('Le moteur hors ligne a renvoyé un segment invalide.');
  }

  return {
    success: true,
    geometry: {
      type: 'LineString',
      coordinates: segments.flatMap((segment, index) => (
        index === 0 ? segment.geometry.coordinates : segment.geometry.coordinates.slice(1)
      )),
    },
    instructions: segments.flatMap((segment) => segment.instructions ?? []),
    summary: {
      distance: segments.reduce((total, segment) => total + segment.summary.distance, 0),
      time: segments.reduce((total, segment) => total + segment.summary.time, 0),
    },
  };
}

export async function getOfflineRoutingStatus() {
  if (!navigator.storage?.getDirectory) {
    return { supported: false, installed: false };
  }

  try {
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle(OFFLINE_DIRECTORY);
    const routingFile = await directory.getFileHandle(ROUTING_FILE);
    const basemapFile = await directory.getFileHandle(BASEMAP_FILE);
    const [routing, basemap] = await Promise.all([
      routingFile.getFile(),
      basemapFile.getFile(),
    ]);
    let versionText = '';
    try {
      const versionFile = await directory.getFileHandle(PACK_VERSION_FILE);
      versionText = await (await versionFile.getFile()).text();
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
    }
    return {
      supported: true,
      installed: routing.size > 0 && basemap.size > 0,
      currentVersion: versionText === PACK_VERSION,
      size: routing.size + basemap.size,
    };
  } catch (error) {
    if (error.name === 'NotFoundError') {
      return { supported: true, installed: false };
    }
    throw error;
  }
}

export async function loadOfflineBasemap() {
  const root = await navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle(OFFLINE_DIRECTORY);
  const file = await directory.getFileHandle(BASEMAP_FILE);
  const pmtiles = new PMTiles(new FileSource(await file.getFile()));
  const header = await pmtiles.getHeader();
  if (header.tileType !== TileType.Mvt) {
    throw new Error('Le paquet cartographique ne contient pas de tuiles vectorielles.');
  }
  return pmtiles;
}

async function downloadFile(asset, fileName, { signal, onProgress, progressOffset, totalSize }) {
  const response = await fetch(asset.url, { signal });
  if (!response.ok || !response.body) {
    throw new Error(`Téléchargement impossible (${response.status || 'réponse vide'}).`);
  }

  const root = await navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle(OFFLINE_DIRECTORY, { create: true });
  const file = await directory.getFileHandle(fileName, { create: true });
  const writable = await file.createWritable();
  const inputSize = asset.compressedSize ?? asset.size;
  const outputSize = asset.uncompressedSize ?? asset.size;
  let downloaded = 0;
  let written = 0;
  const progress = new TransformStream({
    transform(chunk, controller) {
      downloaded += chunk.byteLength;
      onProgress?.(Math.min(99, Math.floor((progressOffset + downloaded) / totalSize * 100)));
      controller.enqueue(chunk);
    },
    flush() {
      if (downloaded !== inputSize) throw new Error('Un fichier du paquet est incomplet.');
    },
  });
  const validateSize = new TransformStream({
    transform(chunk, controller) {
      written += chunk.byteLength;
      controller.enqueue(chunk);
    },
    flush() {
      if (written !== outputSize) throw new Error('Un fichier du paquet est incomplet ou corrompu.');
    },
  });

  try {
    let stream = response.body.pipeThrough(progress);
    if (asset.compressedSize) stream = stream.pipeThrough(new DecompressionStream('gzip'));
    await stream.pipeThrough(validateSize).pipeTo(writable, { signal });
    const saved = await file.getFile();
    if (saved.size !== outputSize) throw new Error('Taille de fichier invalide.');
    return downloaded;
  } catch (error) {
    await writable.abort().catch(() => {});
    throw error;
  }
}

export async function downloadOfflinePack({ signal, onProgress }) {
  if (!navigator.storage?.getDirectory) {
    throw new Error('Le stockage hors ligne n’est pas pris en charge par ce navigateur.');
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('La décompression du paquet n’est pas prise en charge par ce navigateur.');
  }

  const manifestResponse = await fetch(MANIFEST_URL, { signal, cache: 'no-store' });
  if (!manifestResponse.ok) {
    throw new Error('Le paquet hors ligne de la Belgique n’est pas encore disponible.');
  }
  const manifest = await manifestResponse.json();
  const routing = manifest.routing;
  const basemap = manifest.basemap;
  if (
    typeof routing?.url !== 'string' ||
    !Number.isSafeInteger(routing.compressedSize) ||
    routing.compressedSize <= 0 ||
    !Number.isSafeInteger(routing.uncompressedSize) ||
    routing.uncompressedSize <= 0 ||
    typeof basemap?.url !== 'string' ||
    !Number.isSafeInteger(basemap.size) ||
    basemap.size <= 0
  ) {
    throw new Error('Le manifeste du paquet hors ligne est invalide.');
  }
  routing.url = resolvePackAsset(routing.url);
  basemap.url = resolvePackAsset(basemap.url);

  const totalSize = routing.compressedSize + basemap.size;
  const storage = await navigator.storage.estimate();
  if (
    Number.isFinite(storage.quota) &&
    Number.isFinite(storage.usage) &&
    storage.quota - storage.usage < routing.uncompressedSize + basemap.size
  ) {
    throw new Error('Espace libre insuffisant pour installer les cartes et le routage.');
  }

  const root = await navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle(OFFLINE_DIRECTORY, { create: true });
  try {
    await directory.removeEntry(PACK_VERSION_FILE);
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error;
  }
  await downloadFile(routing, ROUTING_FILE, {
    signal, onProgress, progressOffset: 0, totalSize,
  });
  await downloadFile(basemap, BASEMAP_FILE, {
    signal, onProgress, progressOffset: routing.compressedSize, totalSize,
  });
  await loadOfflineBasemap();
  const versionFile = await directory.getFileHandle(PACK_VERSION_FILE, { create: true });
  const versionWriter = await versionFile.createWritable();
  await versionWriter.write(PACK_VERSION);
  await versionWriter.close();
  onProgress?.(100);
}

export async function removeOfflinePack() {
  const root = await navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle(OFFLINE_DIRECTORY);
  for (const file of [ROUTING_FILE, BASEMAP_FILE, PACK_VERSION_FILE]) {
    try {
      await directory.removeEntry(file);
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
    }
  }
}
