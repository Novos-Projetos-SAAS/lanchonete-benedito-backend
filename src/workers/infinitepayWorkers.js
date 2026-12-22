import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { infinitepayPaymentService } from '../services/infinitepayPaymentService.js';
import { domainOutboxService } from '../services/domainOutboxService.js';

import { offHoursBatch } from './offHoursBatch.js';
import { createAdaptiveWorker } from './adaptiveWorker.js';

export async function processInfinitepayWork({ payments = infinitepayPaymentService, outbox = domainOutboxService } = {}) {
  const attempts = await payments.repo.maintainAttempts();
  let processed = 0;
  while (processed < 5 && await payments.processInbox()) processed += 1;
  const events = await outbox.flush(20);
  const initial = await payments.repo.pendingCheckout();
  if (initial) await payments.checkout(initial.id);
  // A failed outbox flush returns undefined and must not count as idle.
  return attempts !== 0 || processed > 0 || events !== 0 || Boolean(initial);
}

const runBatch = () => offHoursBatch(processInfinitepayWork, () => infinitepayPaymentService.repo.hasPendingWork());
const worker = createAdaptiveWorker(5000, runBatch, (error) => {
  if (error.code !== '42P01') logger.warn({ code: error.code ?? 'PAYMENT_WORKER_UNAVAILABLE' }, 'Processamento financeiro aguardando recuperacao');
});

export function startInfinitepayWorkers() {
  if (env.DATABASE_URL && env.NODE_ENV !== 'test') worker.start();
}

export async function stopInfinitepayWorkers() { await worker.stop(); }
