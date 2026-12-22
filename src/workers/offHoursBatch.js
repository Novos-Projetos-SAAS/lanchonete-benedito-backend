import { isOffHours } from '../services/storeEconomy.js';

export async function offHoursBatch(processBatch, hasPendingWork, closed = isOffHours()) {
  if (closed) {
    try {
      if (await hasPendingWork() === false) return false;
    } catch {
      // A failed optimization must never prevent delivery or reconciliation.
    }
  }
  return processBatch();
}
