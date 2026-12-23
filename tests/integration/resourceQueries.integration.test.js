import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthRepository } from '../../src/repositories/authRepository.js';
import { InfinitepayRepository } from '../../src/repositories/infinitepayRepository.js';
import { AuthService } from '../../src/services/authService.js';
import { integrationEnabled, openIsolatedTestDatabase } from './isolatedDatabase.js';

describe.skipIf(!integrationEnabled)('consultas de sessão e filas em PostgreSQL isolado', () => {
  let db;
  beforeAll(async () => { db = await openIsolatedTestDatabase(); });
  afterAll(async () => { await db?.destroy(); });

  it('autentica em uma consulta e respeita alteração de permissão, expiração e revogação', async () => {
    const trx = await db.transaction();
    try {
      const level = await trx('niveis_acesso').where({ ativo: true }).whereNot('nome', 'garcom').first('id');
      const permission = await trx('permissoes').first('id', 'nome');
      const [user] = await trx('usuarios').insert({
        nivel_acesso_id: level.id, nome: 'QA', email: randomUUID() + '@example.invalid', senha_hash: 'fixture-inativa',
      }).returning('id');
      const grant = { usuario_id: user.id, permissao_id: permission.id };
      await trx('permissoes_usuarios').insert(grant);
      const id = randomUUID();
      const future = trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 hour'");
      await trx('sessoes').insert({ id, usuario_id: user.id, expira_em: future, refresh_token_hash: randomUUID() });
      const auth = new AuthService(new AuthRepository(trx));
      const token = auth.accessToken(user, id);
      let queries = 0;
      trx.on('query', () => { queries++; });
      await expect(auth.authenticate(token)).resolves.toMatchObject({ sessionId: id, permissoes: [permission.nome] });
      expect(queries).toBe(1);
      await trx('permissoes_usuarios').where(grant).del();
      await expect(auth.authenticate(token)).resolves.toMatchObject({ permissoes: [] });
      await trx('sessoes').where({ id }).update({ expira_em: trx.fn.now() });
      await expect(auth.authenticate(token)).rejects.toMatchObject({ code: 'INVALID_SESSION' });
      await trx('sessoes').where({ id }).update({ expira_em: future, revogada_em: trx.fn.now() });
      await expect(auth.authenticate(token)).rejects.toMatchObject({ code: 'INVALID_SESSION' });
    } finally {
      await trx.rollback();
    }
  });

  it('consulta em uma viagem as filas vazias, tentativas vencidas e eventos pendentes', async () => {
    const trx = await db.transaction();
    try {
      // As tabelas temporárias usam os tipos reais e isolam o teste de outras filas.
      for (const table of ['infinitepay_tentativas', 'infinitepay_inbox', 'eventos_outbox']) {
        await trx.raw('CREATE TEMP TABLE ?? ON COMMIT DROP AS SELECT * FROM ?? WITH NO DATA', [table, table]);
      }
      const repo = new InfinitepayRepository(trx);
      let queries = 0;
      trx.on('query', () => { queries++; });
      await expect(repo.hasPendingWork()).resolves.toBe(false);
      expect(queries).toBe(1);
      const attempts = () => trx('infinitepay_tentativas');
      await attempts().insert({ estado: 'AGUARDANDO_PAGAMENTO', valid_until: trx.raw("CURRENT_TIMESTAMP + INTERVAL '1 hour'") });
      await expect(repo.hasPendingWork()).resolves.toBe(false);
      await attempts().update({ valid_until: trx.fn.now() });
      await expect(repo.hasPendingWork()).resolves.toBe(true);
      await attempts().update({ estado: 'EXPIRADO' });
      for (const table of ['infinitepay_inbox', 'eventos_outbox']) {
        await trx(table).insert({ estado: 'PENDENTE' });
        await expect(repo.hasPendingWork()).resolves.toBe(true);
        await trx(table).update({ estado: 'PROCESSANDO' });
        await expect(repo.hasPendingWork()).resolves.toBe(true);
        await trx(table).update({ estado: 'CONCLUIDO' });
        await expect(repo.hasPendingWork()).resolves.toBe(false);
      }
    } finally {
      await trx.rollback();
    }
  });
});
