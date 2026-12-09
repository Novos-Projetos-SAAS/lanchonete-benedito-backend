import { afterAll, describe, it, expect } from 'vitest';
import knex from 'knex';
import { beneditoSeedFiles } from '../../src/database/seeds/seedManifest.js';

const enabled = process.env.RUN_DB_INTEGRATION === 'true' && Boolean(process.env.DATABASE_TEST_URL) && process.env.DATABASE_TEST_URL !== process.env.DATABASE_URL && process.env.NODE_ENV !== 'production';
const db = enabled ? knex({ client: 'pg', connection: process.env.DATABASE_TEST_URL, pool: { min: 0, max: 2 } }) : null;
afterAll(async () => { await db?.destroy(); });

describe.skipIf(!enabled)('Lanchonete Benedito: instalação em banco de testes isolado', () => {
  it('aplica as 46 migrations e as seeds da instalação Benedito', async () => {
    const appliedMigrations = await db('knex_migrations').orderBy('id');
    const appliedSeeds = await db('controle_seeds').orderBy('id');
    expect(appliedMigrations).toHaveLength(46);
    expect(appliedSeeds.map(({ nome_arquivo }) => nome_arquivo)).toEqual(beneditoSeedFiles);
  });
  it('começa com a loja fechada e sem categorias ou produtos comerciais', async () => {
    const tables = await db('information_schema.tables').where({ table_schema: 'public' }).pluck('table_name');
    expect(tables).not.toContain('tipos_pao');
    expect(tables).not.toContain('produto_tipos_pao');
    const store = await db('configuracoes_loja').where({ id: 1 }).first();
    expect(store).toMatchObject({ nome_fantasia: 'Lanchonete Benedito', aceitar_pedidos: false });
    for (const table of ['categorias_produtos', 'produtos']) {
      const { total } = await db(table).count('* as total').first();
      expect(Number(total)).toBe(0);
    }
  });
});
