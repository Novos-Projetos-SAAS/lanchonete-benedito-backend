import knex from 'knex';
import { assertSafeTestDatabase } from '../../src/database/testGuard.js';
import configs from '../../knexfile.js';

// URL diferente, sozinha, nao comprova isolamento. Nenhuma conexao de escrita
// e criada antes da verificacao de identidade e TLS pelo guard oficial.
export const integrationEnabled = process.env.RUN_DB_INTEGRATION === 'true';
export async function openIsolatedTestDatabase() {
  await assertSafeTestDatabase(process.env.DATABASE_TEST_URL, process.env.DATABASE_URL);
  return knex(configs.test);
}
