import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { integrationEnabled, openIsolatedTestDatabase } from './isolatedDatabase.js';
import { resetHomologacaoAdmin } from '../../scripts/homologacaoAdmin.mjs';
import { hashPassword, verifyPassword } from '../../src/utils/password.js';

let db;
beforeAll(async () => { if (integrationEnabled) db = await openIsolatedTestDatabase(); });
afterAll(async () => { await db?.destroy(); });

describe.skipIf(!integrationEnabled)('Redefinicao da senha de homologacao', () => {
  it('altera hash, revoga sessao e registra auditoria atomicamente', async () => {
    const email = 'reset-' + randomUUID() + '@example.invalid';
    const level = await db('niveis_acesso').where({ nome: 'admin' }).first();
    const [user] = await db('usuarios').insert({ nivel_acesso_id: level.id, nome: 'Fixture reset', email, senha_hash: await hashPassword('FixtureAntiga123!'), ativo: true }).returning('id');
    const session = randomUUID();
    const client = new pg.Client({ connectionString: process.env.DATABASE_TEST_URL });
    try {
      await db('sessoes').insert({ id: session, usuario_id: user.id, refresh_token_hash: randomUUID().replaceAll('-', '').repeat(2), expira_em: new Date(Date.now() + 3600000) });
      await client.connect();
      const password = await resetHomologacaoAdmin(client, email);
      const updated = await db('usuarios').where({ id: user.id }).first();
      expect((await verifyPassword(password, updated.senha_hash)).valid).toBe(true);
      expect((await verifyPassword('FixtureAntiga123!', updated.senha_hash)).valid).toBe(false);
      expect((await db('sessoes').where({ id: session }).first()).revogada_em).not.toBeNull();
      const log = await db('logs').where({ usuario_id: user.id, acao: 'HOMOLOGACAO_RESET_ADMIN' }).first();
      expect(log.recurso_id).toBe(String(user.id));
    } finally {
      await client.end().catch(() => {});
      await db('logs').where({ usuario_id: user.id }).delete();
      await db('usuarios').where({ id: user.id }).delete();
    }
  });
});
