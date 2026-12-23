/* global process, console, URL */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { assertSafeTestDatabase } from '../src/database/testGuard.js';
import { assertCanMigrate } from '../src/database/migrationGuard.js';
import { EXPECTED_MIGRATIONS } from '../src/database/testIntegrity.js';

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
  for (const name of EXPECTED_MIGRATIONS.slice(0, 11)) await db.migrate.up({ name });
  // Dados tradicionais anteriores ao módulo de atendimento (schema de main).
  const [role] = await db('niveis_acesso').insert({ nome: 'qa' }).returning('id');
  const [user] = await db('usuarios').insert({ nivel_acesso_id: role.id, nome: 'QA', email: 'upgrade@example.invalid', senha_hash: 'fixture' }).returning('id');
  const [method] = await db('metodos_pagamento').insert({ codigo: 'DINHEIRO', nome: 'Dinheiro' }).returning('id');
  const [order] = await db('pedidos').insert({ codigo_acompanhamento: randomUUID(), canal_pedido: 'PAINEL', cliente_nome: 'QA', cliente_telefone: '18999999999', tipo_entrega: 'RETIRADA', metodo_pagamento_id: method.id, metodo_pagamento_nome_snapshot: 'Dinheiro', subtotal: '25.00', total: '25.00', status: 'ENTREGUE', status_pagamento: 'PAGO', criado_por_usuario_id: user.id }).returning('id');
  const legacy = await db('pedidos').where({ id: order.id }).first('id', 'subtotal', 'taxa_entrega', 'total', 'status', 'status_pagamento', 'metodo_pagamento_id');
  for (const name of EXPECTED_MIGRATIONS.slice(11, 17)) await db.migrate.up({ name });
  assert.deepEqual(await db('pedidos').where({ id: order.id }).first('id', 'subtotal', 'taxa_entrega', 'total', 'status', 'status_pagamento', 'metodo_pagamento_id'), legacy);
  assert.equal((await db('pedidos').where({ id: order.id }).first('comanda_id')).comanda_id, null);
  assert.equal((await db('caixa_movimentos').count('* as total').first()).total, '0');
  // Histórico financeiro do schema 017, com turno fechado.
  const [shift] = await db('caixas').insert({ chave: randomUUID(), saldo_inicial: '50.00', aberto_por: user.id }).returning('id');
  await db('caixa_movimentos').insert({ caixa_id: shift.id, chave: 'manual:' + randomUUID(), tipo: 'SUPRIMENTO', origem: 'CAIXA', metodo: 'DINHEIRO', valor: '10.00', motivo: 'QA', usuario_id: user.id });
  await db('caixas').where({ id: shift.id }).update({ status: 'FECHADO', versao: 2, fechado_por: user.id, fechado_em: db.fn.now(), dinheiro_esperado: '60.00', dinheiro_contado: '60.00', diferenca: '0.00' });
  const before = await db('caixa_movimentos').orderBy('id'); const closedBefore = await db('caixas').orderBy('id');
  await assertCanMigrate(db);
  const [, applied] = await db.migrate.latest();
  assert.deepEqual(applied, EXPECTED_MIGRATIONS.slice(17));
  assert.deepEqual(await db('caixa_movimentos').orderBy('id'), before);
  assert.deepEqual(await db('caixas').orderBy('id'), closedBefore);
  assert.deepEqual(await db('knex_migrations').orderBy('id').pluck('name'), EXPECTED_MIGRATIONS);
  assert.equal(await db.schema.hasTable('comandas_estornos'), true);
  console.log('Upgrade 011 -> 017 -> 021 verificado, pedidos tradicionais e historico financeiro preservados.');
} finally { await db.destroy(); }
