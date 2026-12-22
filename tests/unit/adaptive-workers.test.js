import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdaptiveWorker } from '../../src/workers/adaptiveWorker.js';
import { processInfinitepayWork } from '../../src/workers/infinitepayWorkers.js';
import { processPushBatch } from '../../src/notifications/pushWorker.js';

describe('workers adaptativos', () => {
  afterEach(() => vi.useRealTimers());

  it('reduz os ciclos vazios e retoma após trabalho ou erro', async () => {
    vi.useFakeTimers();
    const run = vi.fn().mockResolvedValue(false);
    const report = vi.fn();
    const worker = createAdaptiveWorker(5000, run, report);
    worker.start();
    worker.start();
    await vi.advanceTimersByTimeAsync(60000);
    expect(run).toHaveBeenCalledTimes(7);
    run.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('offline'));
    await vi.advanceTimersByTimeAsync(15000);
    expect(run).toHaveBeenCalledTimes(10);
    expect(report).toHaveBeenCalledOnce();
    await worker.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aguarda lote lento sem sobreposição e sem reagendar após parada', async () => {
    vi.useFakeTimers();
    const { promise, resolve } = Promise.withResolvers();
    const run = vi.fn(() => promise);
    const worker = createAdaptiveWorker(5000, run, vi.fn());
    worker.start();
    await vi.advanceTimersByTimeAsync(30000);
    const stopped = worker.stop();
    expect(stopped).toBeInstanceOf(Promise);
    resolve(true);
    await stopped;
    await vi.advanceTimersByTimeAsync(30000);
    expect(run).toHaveBeenCalledOnce();
  });

  it('preserva intervalo para checkout, manutenção, inbox, outbox e falha da outbox', async () => {
    const payments = { repo: { maintainAttempts: vi.fn().mockResolvedValue(0), pendingCheckout: vi.fn() }, processInbox: vi.fn(), checkout: vi.fn() };
    const outbox = { flush: vi.fn().mockResolvedValue(0) };
    const work = () => processInfinitepayWork({ payments, outbox });
    expect(await work()).toBe(false);
    payments.repo.pendingCheckout.mockResolvedValueOnce({ id: 1 });
    expect(await work()).toBe(true);
    payments.repo.maintainAttempts.mockResolvedValueOnce(1);
    expect(await work()).toBe(true);
    payments.processInbox.mockResolvedValueOnce(true);
    expect(await work()).toBe(true);
    outbox.flush.mockResolvedValueOnce(1).mockResolvedValueOnce(undefined);
    expect(await work()).toBe(true);
    expect(await work()).toBe(true);
  });

  it('distingue fila vazia de pedido bloqueado e limita lote push', async () => {
    const next = vi.fn().mockResolvedValue({ processed: false, reason: 'empty' });
    expect(await processPushBatch(next)).toBe(false);
    next.mockResolvedValueOnce({ processed: false, reason: 'order_unavailable' });
    expect(await processPushBatch(next)).toBe(true);
    next.mockResolvedValueOnce({ processed: true });
    expect(await processPushBatch(next)).toBe(true);
    next.mockClear().mockResolvedValue({ processed: true });
    expect(await processPushBatch(next)).toBe(true);
    expect(next).toHaveBeenCalledTimes(20);
  });
});
