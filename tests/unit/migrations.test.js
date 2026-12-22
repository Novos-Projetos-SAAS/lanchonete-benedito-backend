import { afterAll, describe, expect, it } from 'vitest';
import { up as replicateCatalog } from '../../src/database/migrations/023_replicar_lanches_tradicionais.js';
import knex from 'knex';
import { BASELINE_MIGRATIONS } from '../../src/database/migrationGuard.js';
import { seedFiles } from '../../src/database/seeds/seedManifest.js';

const compiler = knex({ client: 'pg' });

afterAll(async () => compiler.destroy());

describe('migrations PostgreSQL', () => {
  it('compila as migrations da base para SQL sem executar DDL', async () => {
    const files = Object.keys(import.meta.glob('../../src/database/migrations/*.js')).sort();
    expect(files.map((file) => file.split('/').at(-1))).toEqual([
      ...BASELINE_MIGRATIONS,
      '023_replicar_lanches_tradicionais.js',
    ]);

    for (const file of files.slice(0, BASELINE_MIGRATIONS.length)) {
      const statements = [];
      const fakeKnex = Object.assign(
        () => ({ whereNull() { return this; }, update(values) { statements.push({ sql: 'update-compilation-sentinel', bindings: [values] }); return Promise.resolve(); } }),
        {
          fn: compiler.fn,
          schema: {
          createTable(name, callback) {
            const sql = compiler.schema.createTable(name, callback).toSQL();
            statements.push(...sql);
            return Promise.resolve();
          },
          alterTable(name, callback) {
            const sql = compiler.schema.alterTable(name, callback).toSQL();
            statements.push(...sql);
            return Promise.resolve();
          },
        },
        raw(sql, bindings) {
          statements.push(compiler.raw(sql, bindings).toSQL());
          return Promise.resolve();
        },
      });
      const migration = await import(file);
      await expect(migration.up(fakeKnex)).resolves.toBeUndefined();
      expect(statements.length, file).toBeGreaterThan(0);
    }
  });

  it('executa a migration de dados 023 sem publicar cópias nem duplicar produtos', async () => {
    const categories = [{ id: 1, nome: 'Lanches artesanais' }, { id: 2, nome: 'Lanches tradicionais' }];
    const copies = [];
    const db = (table) => ({
      whereNull() { return this; },
      whereRaw() { return table === 'categorias_produtos' ? categories : this; },
      where() { return table === 'produtos' ? this : []; },
      orderBy() { return [{ id: 3, nome: 'Teste', preco_base: '10.00', ativo: true }]; },
      first() { return copies[0]; },
      insert(values) {
        copies.push(values);
        return { returning: () => [{ id: 4 }] };
      },
    });
    await replicateCatalog(db);
    await replicateCatalog(db);
    expect(copies).toEqual([expect.objectContaining({
      categoria_id: 2, nome: 'Teste', preco_base: null, ativo: false, disponivel_hoje: false,
    })]);
  });

  it('mantém as treze seeds versionadas, incluindo imagens e atendimento', () => {
    expect(seedFiles).toHaveLength(13);
  });
});
