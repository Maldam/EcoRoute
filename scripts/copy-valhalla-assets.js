import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'node_modules', 'valhalla-wasm');
const destination = resolve(root, 'public');

await mkdir(destination, { recursive: true });
await Promise.all(
  ['valhalla.js', 'valhalla.wasm'].map((asset) =>
    copyFile(resolve(source, asset), resolve(destination, asset)),
  ),
);
