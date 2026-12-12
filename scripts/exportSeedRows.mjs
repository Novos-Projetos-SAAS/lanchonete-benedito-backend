import knex from 'knex';
import configs from '../knexfile.js';
import { assertSafeTestDatabase } from '../src/database/testGuard.js';
const destination = new URL(process.env.DATABASE_TEST_URL ?? '');
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.NODE_ENV !== 'test' || destination.hostname !== '127.0.0.1' || destination.port !== '54329' || destination.pathname !== '/benedito_test_ci') throw new Error('Somente CI descartavel');
await assertSafeTestDatabase(process.env.DATABASE_TEST_URL, process.env.DATABASE_URL);
const db = knex(configs.test);
try {
  for (const table of ['categorias_produtos','produtos','niveis_acesso','permissoes','metodos_pagamento','infinitepay_configuracoes','configuracoes_loja','catalogo_relatorios','usuarios','controle_seeds']) {
    let rows = await db(table).select('*').orderBy('id');
    if (table === 'usuarios') {
      if (rows.length !== 1 || rows[0].email !== 'admin-homologacao@example.invalid') throw new Error('Usuario inesperado');
      rows = rows.map(({ senha_hash, ...row }) => ({ ...row, senha_hash: '__HASH_LOCAL_ONLY__' }));
    }
    console.log('SEED_EXPORT ' + JSON.stringify({ table, rows }));
  }
  console.log('SEED_EXPORT_COMPLETE');
} finally { await db.destroy(); }
