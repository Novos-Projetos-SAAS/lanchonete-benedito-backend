import { pathToFileURL } from 'node:url';
import { getDb, closeDb } from '../connection.js';
import { ensureBaselineForSeeds } from '../migrationGuard.js';
import { inspectSeedHistory } from '../testIntegrity.js';
import { loadSeedDescriptors } from './seedManifest.js';
import { applySeedDescriptor } from './applySeedDescriptor.js';

export { applySeedDescriptor };

export async function runVersionedSeeds({ db = getDb(), importer = (url) => import(url.href) } = {}) {
  await ensureBaselineForSeeds(db);
  const descriptors = await loadSeedDescriptors();
  const applied = await db('controle_seeds').select('nome_arquivo', 'checksum_sha256').orderBy('id');
  inspectSeedHistory(applied, descriptors);
  const result = [];
  for (const descriptor of descriptors) {
    result.push(await applySeedDescriptor(db, descriptor, { importer }));
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runVersionedSeeds()
    .then((result) => process.stdout.write(`${JSON.stringify(result, null, 2)}\n`))
    .finally(closeDb)
    .catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
}
