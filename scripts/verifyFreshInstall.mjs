/* global URL, console */
import { readdir } from 'node:fs/promises';
import { loadSeedDescriptors, seedFiles } from '../src/database/seeds/seedManifest.js';
import { validateLocalMigrationNames, validateLocalSeedDescriptors } from '../src/database/testIntegrity.js';

async function listFiles(relativeDirectory) {
  const entries = await readdir(new URL(relativeDirectory, import.meta.url), { withFileTypes: true });
  return entries.filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => entry.name).sort();
}

const [migrationNames, seedNames, descriptors] = await Promise.all([
  listFiles('../src/database/migrations/'),
  listFiles('../src/database/seeds/versions/'),
  loadSeedDescriptors(),
]);

validateLocalMigrationNames(migrationNames);
validateLocalSeedDescriptors(descriptors);
if (JSON.stringify(seedNames) !== JSON.stringify([...seedFiles].sort())) {
  throw new Error('Os arquivos de seed devem corresponder exatamente ao manifesto ativo.');
}
for (const { file, url } of descriptors) {
  const seed = await import(url.href);
  if (typeof seed.apply !== 'function') throw new Error(`Seed ${file} sem função apply.`);
}

console.log(`Manifestos válidos com ${migrationNames.length} migrations e ${seedFiles.length} seeds.`);
