/* global process, console, URL */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { assertSafeTestDatabase } from '../src/database/testGuard.js';
import { BASELINE_MIGRATIONS, assertCanMigrate } from '../src/database/migrationGuard.js';

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUN_DB_INTEGRATION !== 'true') throw new Error('Ensaio somente em CI descartavel.');
const target = new URL(process.env.DATABASE_TEST_URL);
if (target.hostname !== '127.0.0.1' || target.port !== '54329' || target.pathname !== '/benedito_test_ci') throw new Error('Endpoint CI inesperado.');
target.pathname = '/benedito_upgrade_ci';
await assertSafeTestDatabase(target.href, process.env.DATABASE_URL);
const db = knex({ client: 'pg', connection: { connectionString: target.href }, migrations: { directory: './src/database/migrations', tableName: 'knex_migrations', extension: 'js' } });
try {
  const { rows: [identity] } = await db.raw("SELECT current_database() AS db, current_setting('neon.project_id',true) AS neon");
  assert.equal(identity.db, 'benedito_upgrade_ci'); assert.equal(identity.neon, null);
  await assertCanMigrate(db);
  for (const name of BASELINE_MIGRATIONS.slice(0, -1)) await db.migrate.up({ name });
  // Dados financeiros reais do schema anterior, com turno fechado.
  const [role] = await db('niveis_acesso').insert({ nome: 'qa' }).returning('id');
  const [user] = await db('usuarios').insert({ nivel_acesso_id: role.id, nome: 'QA', email: 'upgrade@example.invalid', senha_hash: 'fixture' }).returning('id');
  const [shift] = await db('caixas').insert({ chave: randomUUID(), saldo_inicial: '50.00', aberto_por: user.id }).returning('id');
  await db('caixa_movimentos').insert({ caixa_id: shift.id, chave: 'manual:' + randomUUID(), tipo: 'SUPRIMENTO', origem: 'CAIXA', metodo: 'DINHEIRO', valor: '10.00', motivo: 'QA', usuario_id: user.id });
  await db('caixas').where({ id: shift.id }).update({ status: 'FECHADO', versao: 2, fechado_por: user.id, fechado_em: db.fn.now(), dinheiro_esperado: '60.00', dinheiro_contado: '60.00', diferenca: '0.00' });
  const before = await db('caixa_movimentos').orderBy('id'); const closedBefore = await db('caixas').orderBy('id');
  await assertCanMigrate(db);
  const [, applied] = await db.migrate.latest();
  assert.deepEqual(applied, [BASELINE_MIGRATIONS.at(-1)]);
  assert.deepEqual(await db('caixa_movimentos').orderBy('id'), before);
  assert.deepEqual(await db('caixas').orderBy('id'), closedBefore);
  assert.deepEqual(await db('knex_migrations').orderBy('id').pluck('name'), BASELINE_MIGRATIONS);
  assert.equal(await db.schema.hasTable('comandas_estornos'), true);
  console.log('Upgrade 017 -> 018 verificado, historico financeiro preservado.');
} finally { await db.destroy(); }
