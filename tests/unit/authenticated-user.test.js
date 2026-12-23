import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { WAITER_PERMISSIONS } from '../../src/config/constants.js';
import { AuthRepository } from '../../src/repositories/authRepository.js';
import { AuthService } from '../../src/services/authService.js';

const db = knex({ client: 'pg' });
const repo = new AuthRepository(db);

afterEach(() => vi.restoreAllMocks());

it('valida sessão, usuário, nível e permissões em uma única consulta por autenticação', async () => {
  const service = new AuthService(repo);
  const secret = randomUUID();
  vi.spyOn(service, 'requireSecret').mockReturnValue(secret);
  const sid = randomUUID();
  const token = service.accessToken({ id: 7 }, sid);
  const rows = [{ id: 7, nivel: 'operador', permissoes: ['pedidos.listar'] }];
  vi.spyOn(db.client, 'acquireConnection').mockResolvedValue({});
  vi.spyOn(db.client, 'releaseConnection').mockResolvedValue();
  const query = vi.spyOn(db.client, '_query').mockImplementation(async (_, statement) => {
    statement.response = { command: 'SELECT', rows };
    return statement;
  });

  await expect(service.authenticate(token)).resolves.toMatchObject({ sessionId: sid, permissoes: ['pedidos.listar'] });
  expect(query).toHaveBeenCalledOnce();
  const { sql, bindings } = query.mock.calls[0][1];
  expect(bindings).toEqual(expect.arrayContaining(['7', sid, true, true]));
  for (const predicate of [
    '"u"."ativo" =', '"n"."ativo" =', '"u"."deletado_em" is null', '"s"."id" =',
    '"s"."usuario_id" = "u"."id"', '"s"."revogada_em" is null', '"s"."expira_em" > CURRENT_TIMESTAMP',
    '"pu"."usuario_id" = "u"."id"',
  ]) expect(sql).toContain(predicate);
  expect(sql).not.toMatch(/senha_hash|refresh_token_hash/);

  rows[0].permissoes = null;
  await expect(service.authenticate(token)).resolves.toMatchObject({ permissoes: [] });
  rows.length = 0;
  await expect(service.authenticate(token)).rejects.toMatchObject({ code: 'INVALID_SESSION' });
  expect(query).toHaveBeenCalledTimes(3);
});

it('mantém permissões padrão do garçom sem duplicar concessões explícitas', async () => {
  const first = async () => ({ nivel: 'garcom', permissoes: [WAITER_PERMISSIONS[0]] });
  expect((await repo.readUser({ first })).permissoes).toEqual([...WAITER_PERMISSIONS]);
});
