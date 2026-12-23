import { describe, expect, it, vi } from 'vitest';
import { createInfinitepayBatch, processInfinitepayWork } from '../../src/workers/infinitepayWorkers.js';
import { createAdaptiveWorker } from '../../src/workers/adaptiveWorker.js';
import { InfinitepayRepository } from '../../src/repositories/infinitepayRepository.js';

function fixture() {
  const raw = vi.fn().mockResolvedValue({ rows: [{ pending: false }] });
  const repo = new InfinitepayRepository({ raw });
  vi.spyOn(repo, 'maintainAttempts').mockResolvedValue(0);
  vi.spyOn(repo, 'pendingCheckout').mockResolvedValue(undefined);
  const payments = { repo, processInbox: vi.fn().mockResolvedValue(false), checkout: vi.fn() };
  const outbox = { flush: vi.fn().mockResolvedValue(0) };
  return { raw, payments, outbox, run: createInfinitepayBatch({ payments, outbox }) };
}

describe('sondagem financeira durante todo o expediente', () => {
  it('substitui quatro leituras por uma por ciclo ocioso sem alterar a cadência', async () => {
    vi.useFakeTimers();
    const { raw, payments, outbox, run } = fixture();
    const worker = createAdaptiveWorker(5000, run, vi.fn());
    try {
      worker.start();
      await vi.advanceTimersByTimeAsync(3_600_000 - 1);
      expect(raw).toHaveBeenCalledTimes(361);
      expect(payments.repo.maintainAttempts).not.toHaveBeenCalled();
      expect(payments.processInbox).not.toHaveBeenCalled();
      expect(outbox.flush).not.toHaveBeenCalled();
      expect(payments.repo.pendingCheckout).not.toHaveBeenCalled();
      const sql = raw.mock.calls[0][0];
      expect(sql).toContain("'CRIANDO', 'AGUARDANDO_CRIACAO'");
      expect(sql).toContain("estado = 'AGUARDANDO_PAGAMENTO' AND valid_until <= CURRENT_TIMESTAMP");
      for (const queue of ['infinitepay_inbox', 'eventos_outbox']) {
        expect(sql).toContain(`FROM ${queue} WHERE estado IN ('PENDENTE', 'PROCESSANDO')`);
      }
    } finally {
      await worker.stop();
      vi.useRealTimers();
    }
  });

  it('verifica novamente a cada ciclo e dispensa a sondagem após atividade', async () => {
    const { raw, payments, outbox, run } = fixture();
    expect(await run()).toBe(false);
    raw.mockResolvedValueOnce({ rows: [{ pending: true }] });
    payments.repo.maintainAttempts.mockResolvedValueOnce(1);
    payments.repo.pendingCheckout.mockResolvedValueOnce({ id: 'novo' });
    payments.processInbox.mockResolvedValueOnce(true);
    outbox.flush.mockResolvedValueOnce(1);
    expect(await run()).toBe(true);
    expect(payments.checkout).toHaveBeenCalledWith('novo');
    expect(payments.processInbox).toHaveBeenCalledTimes(2);
    expect(outbox.flush).toHaveBeenCalledWith(20);
    expect(await run()).toBe(false);
    expect(raw).toHaveBeenCalledTimes(2);
    expect(await run()).toBe(false);
    expect(raw).toHaveBeenCalledTimes(3);
  });

  it('preserva o lote completo quando a sondagem falha ou não retorna um booleano', async () => {
    const { raw, payments, outbox, run } = fixture();
    raw.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ rows: [] });
    await run();
    await run();
    expect(payments.repo.maintainAttempts).toHaveBeenCalledTimes(2);
    expect(payments.processInbox).toHaveBeenCalledTimes(2);
    expect(outbox.flush).toHaveBeenCalledTimes(2);
    expect(payments.repo.pendingCheckout).toHaveBeenCalledTimes(2);
  });

  it('não sobrepõe sondagens e aguarda o lote em andamento no encerramento', async () => {
    vi.useFakeTimers();
    const { raw, payments, run } = fixture();
    const pending = Promise.withResolvers();
    raw.mockReturnValueOnce(pending.promise);
    const worker = createAdaptiveWorker(5000, run, vi.fn());
    try {
      worker.start();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(raw).toHaveBeenCalledOnce();
      const stopped = worker.stop();
      pending.resolve({ rows: [{ pending: true }] });
      await stopped;
      expect(payments.repo.maintainAttempts).toHaveBeenCalledOnce();
    } finally {
      pending.resolve({ rows: [] });
      await worker.stop();
      vi.useRealTimers();
    }
  });
});

describe('recuperacao depois do commit', () => {
  it('recupera tentativa que nunca foi enviada, sem reabrir resultado incerto', async () => {
    const payments = { repo: { maintainAttempts: vi.fn(), pendingCheckout: vi.fn(async () => ({ id: 'never-sent' })) }, processInbox: vi.fn(async () => false), checkout: vi.fn() };
    const outbox = { flush: vi.fn() };
    await processInfinitepayWork({ payments, outbox });
    expect(payments.repo.pendingCheckout).toHaveBeenCalledOnce();
    expect(payments.checkout).toHaveBeenCalledWith('never-sent');
    expect(outbox.flush).toHaveBeenCalled();
  });
});
