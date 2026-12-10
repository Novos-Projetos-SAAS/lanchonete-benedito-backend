import { afterAll, describe, it, expect } from 'vitest';
import knex from 'knex';
import { BASELINE_MIGRATIONS } from '../../src/database/migrationGuard.js';
import { seedFiles } from '../../src/database/seeds/seedManifest.js';

const enabled = process.env.RUN_DB_INTEGRATION === 'true' && Boolean(process.env.DATABASE_TEST_URL) && process.env.DATABASE_TEST_URL !== process.env.DATABASE_URL && process.env.NODE_ENV !== 'production';
const db = enabled ? knex({ client: 'pg', connection: process.env.DATABASE_TEST_URL, pool: { min: 0, max: 2 } }) : null;
afterAll(async () => { await db?.destroy(); });

describe.skipIf(!enabled)('Castro Pires: instalação em banco de testes isolado', () => {
  it('aplica a cadeia de migrations e seeds da Castro Pires', async () => {
    const appliedMigrations = await db('knex_migrations').orderBy('id');
    const appliedSeeds = await db('controle_seeds').orderBy('id');
    expect(appliedMigrations.map(({ name }) => name)).toEqual(BASELINE_MIGRATIONS);
    expect(appliedSeeds.map(({ nome_arquivo }) => nome_arquivo)).toEqual(seedFiles);
  });
  it('começa com a loja fechada e o catálogo vazio', async () => {
    const tables = await db('information_schema.tables').where({ table_schema: 'public' }).pluck('table_name');
    expect(tables).toContain('tipos_pao');
    expect(tables).toContain('produto_tipos_pao');
    const store = await db('configuracoes_loja').where({ id: 1 }).first();
    expect(store).toMatchObject({ nome_fantasia: 'Castro Pires', aceitar_pedidos: false });
    for (const table of ['categorias_produtos', 'produtos', 'tipos_pao']) {
      const { total } = await db(table).count('* as total').first();
      expect(Number(total)).toBe(0);
    }
  });
});
