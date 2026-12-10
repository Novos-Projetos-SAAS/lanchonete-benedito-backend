/* global console, process */
import knex from 'knex';
import configs from '../knexfile.js';
import { assertCanMigrate } from '../src/database/migrationGuard.js';

const environment = process.env.NODE_ENV || 'development';
const config = configs[environment];
if (!config?.connection) {
  throw new Error(`Conexão PostgreSQL ausente para ${environment}.`);
}

const db = knex(config);
try {
  await assertCanMigrate(db);
  const [, applied] = await db.migrate.latest();
  console.log(applied.length ? `Migrations aplicadas: ${applied.join(', ')}.` : 'Migrations em dia.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
