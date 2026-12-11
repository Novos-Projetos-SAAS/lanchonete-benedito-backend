import { describe, expect, it } from 'vitest';
import { attemptIdentity, resolveIdempotency } from '../../src/services/orderAttempt.js';

describe('tentativas de pedido', () => {
  const key = '71111111-1111-4111-8111-111111111111';
  it('preserva a chave pública anterior e separa os operadores', () => {
    expect(attemptIdentity(key).chave).toBe(key);
    expect(attemptIdentity(key, 1).chave).not.toBe(key);
    expect(attemptIdentity(key, 1).chave).not.toBe(attemptIdentity(key, 2).chave);
    expect(() => attemptIdentity(undefined, 1)).toThrow();
  });

  it('protege a chave de recuperação e recusa envio antigo após limpeza', () => {
    const expired = `cp2.${Date.now() - 25 * 3600000}.${key}`;
    expect(attemptIdentity(`cp2.${Date.now()}.${key}`).chave).not.toContain(key);
    expect(() => attemptIdentity(expired)).toThrowError(expect.objectContaining({ code: 'IDEMPOTENCY_EXPIRED' }));
  });

  it('bloqueia uma tentativa encerrada e uma chave em processamento', () => {
    expect(() => resolveIdempotency({ estado: 'FALHOU' }, 'hash')).toThrowError(expect.objectContaining({ code: 'IDEMPOTENCY_CLOSED' }));
    expect(() => resolveIdempotency({ estado: 'PROCESSANDO', payload_hash: 'hash' }, 'hash')).toThrowError(expect.objectContaining({ code: 'IDEMPOTENCY_PENDING' }));
  });
});
