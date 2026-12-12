import { afterAll, describe, expect, it } from 'vitest';
import knex from 'knex';
import { BASELINE_MIGRATIONS } from '../../src/database/migrationGuard.js';
import { seedFiles } from '../../src/database/seeds/seedManifest.js';

const compiler = knex({ client: 'pg' });

afterAll(async () => compiler.destroy());

describe('migrations PostgreSQL', () => {
  it('compila as migrations da base para SQL sem executar DDL', async () => {
    const files = Object.keys(import.meta.glob('../../src/database/migrations/*.js')).sort();
    expect(files.map((file) => file.split('/').at(-1))).toEqual(BASELINE_MIGRATIONS);

    for (const file of files) {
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

  it('mantém as treze seeds versionadas, incluindo imagens e atendimento', () => {
    expect(seedFiles).toHaveLength(13);
  });
});
