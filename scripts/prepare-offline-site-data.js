import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [sourcePath, destinationPath] = process.argv.slice(2);
if (!sourcePath || !destinationPath) {
  throw new Error('Usage: node prepare-offline-site-data.js <release-dir> <site-dir>');
}

const source = resolve(sourcePath);
const destination = resolve(destinationPath);
const manifest = JSON.parse(await readFile(resolve(source, 'manifest.json'), 'utf8'));
const files = [
  {
    name: 'BE_routing.tar.gz',
    url: './BE_routing.tar.gz',
    size: manifest.routing?.compressedSize,
  },
  {
    name: 'BE.pmtiles',
    url: './BE.pmtiles',
    size: manifest.basemap?.size,
  },
];

if (files.some((file) => !Number.isSafeInteger(file.size) || file.size <= 0)) {
  throw new Error('Le manifeste de release ne contient pas les tailles des fichiers.');
}

await mkdir(destination, { recursive: true });
for (const file of files) {
  const sourceFile = resolve(source, file.name);
  if ((await stat(sourceFile)).size !== file.size) {
    throw new Error(`Taille invalide pour ${file.name}.`);
  }
  await copyFile(sourceFile, resolve(destination, file.name));
}

manifest.routing.url = files[0].url;
manifest.basemap.url = files[1].url;
await writeFile(resolve(destination, 'manifest.json'), JSON.stringify(manifest, null, 2));
