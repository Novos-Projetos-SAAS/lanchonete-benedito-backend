import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { env, validateRuntimeEnv } from '../../src/config/env.js';
import { authController } from '../../src/controllers/authController.js';
import { AuthService } from '../../src/services/authService.js';
import { createRateLimiter, RATE_LIMIT_POLICIES } from '../../src/middlewares/security.js';
import { authRoutes } from '../../src/routes/authRoutes.js';
import { randomToken, sha256, signValue } from '../../src/utils/crypto.js';

const original = { ...env };
afterEach(() => {
  Object.assign(env, original);
  vi.unstubAllEnvs();
});

describe('segurança da sessão', () => {
  it('impede o armazenamento da resposta que contém o token CSRF', async () => {
    env.JWT_SECRET = randomToken();
    const app = express().use('/auth', authRoutes);
    await request(app).get('/auth/csrf').expect(200).expect('Cache-Control', /no-store/);
  });

  it('reutiliza somente cookies CSRF assinados para não invalidar outras abas', () => {
    env.JWT_SECRET = randomToken();
    const token = signValue(randomToken(24), env.JWT_SECRET);
    const res = { cookie: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
    authController.csrf({ cookies: { ls_csrf: token } }, res);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: { csrf_token: token } }));
    expect(res.cookie).not.toHaveBeenCalled();
    authController.csrf({ cookies: { ls_csrf: 'forjado' } }, res);
    expect(res.cookie).toHaveBeenCalledWith('ls_csrf', expect.not.stringMatching(/^forjado$/), expect.any(Object));
  });

  it('mantém a revogação de todas as sessões se um refresh antigo for reapresentado', async () => {
    const trx = {};
    const repository = {
      database: { transaction: (run) => run(trx) },
      findSessionForUpdate: async () => ({
        usuario_id: '1', refresh_token_hash: sha256('atual'), expira_em: new Date(Date.now() + 60000),
      }),
      revokeAll: vi.fn(),
    };
    await expect(new AuthService(repository).refresh('sessao.anterior')).rejects.toMatchObject({ code: 'REFRESH_REPLAY' });
    expect(repository.revokeAll).toHaveBeenCalledWith('1', trx);
  });

  it.each([0, 1, 2])('ignora IPs falsos à esquerda da cadeia com %i proxies', async (hops) => {
    const app = express();
    app.set('trust proxy', hops);
    app.post('/', createRateLimiter('refresh'), (_req, res) => res.sendStatus(204));
    const chain = (client, index) => [`198.51.100.${index}`, client, ...(hops === 2 ? ['192.0.2.10'] : [])].join(', ');
    for (let index = 1; index <= RATE_LIMIT_POLICIES.refresh.limit; index++) {
      await request(app).post('/').set('X-Forwarded-For', chain('203.0.113.1', index)).expect(204);
    }
    await request(app).post('/').set('X-Forwarded-For', chain('203.0.113.1', 99)).expect(429);
    await request(app).post('/').set('X-Forwarded-For', chain('203.0.113.2', 99)).expect(hops ? 204 : 429);
  });

  it.each([['production', 'https://admin.example.org:8443'], ['development', 'http://localhost:3000']])(
    'aceita origem exata em %s', (mode, origin) => {
      vi.stubEnv('ALLOWED_ORIGINS', origin);
      Object.assign(env, { NODE_ENV: mode, allowedOrigins: [origin], DATABASE_URL: 'postgres://example.invalid/db', JWT_SECRET: randomToken() });
      expect(validateRuntimeEnv).not.toThrow();
    },
  );

  it.each(['https://*.example.org', 'https://usuario@example.org', 'https://example.org/caminho',
    'https://example.org?x=1', 'https://example.org#x', 'http://example.org'])('recusa origem insegura em produção (%s)', (origin) => {
    vi.stubEnv('ALLOWED_ORIGINS', origin);
    Object.assign(env, { NODE_ENV: 'production', allowedOrigins: [origin], DATABASE_URL: 'postgres://example.invalid/db', JWT_SECRET: randomToken() });
    expect(validateRuntimeEnv).toThrow(/ALLOWED_ORIGINS/);
  });
});
