import { DateTime } from 'luxon';
import { isWithinSchedule, storeService } from './storeService.js';
import { publicCache } from '../utils/publicCache.js';
import { domainEvents } from '../realtime/domainEvents.js';

const statusCache = publicCache(5_000);
const maxDelay = 300_000;
let closedUntil = 0;
let revision = 0;
let checkAfter = 0;

// Never block a worker waiting for the schedule. Unknown means normal processing.
export function isOffHours() {
  const now = Date.now();
  if (now >= checkAfter) {
    checkAfter = now + 30_000;
    void publicStoreStatus().catch(() => { /* Retry on the next check. */ });
  }
  return now < closedUntil;
}

// Only the backend clock and the effective store mode determine idle cadence.
export function operationWindow(status, now = DateTime.now()) {
  if (status.modo_operacao !== 'AUTOMATICO' || !Array.isArray(status.horarios)) {
    return { closed: status.modo_operacao === 'FECHADO_MANUAL' && status.aberta === false, delay: maxDelay };
  }
  const open = isWithinSchedule(status.horarios, now).open;
  const minute = now.startOf('minute');
  let delay = maxDelay;
  for (let offset = 1; offset <= 5; offset++) {
    const next = minute.plus({ minutes: offset });
    if (isWithinSchedule(status.horarios, next).open !== open) {
      delay = next.toMillis() - now.toMillis();
      break;
    }
  }
  return { closed: !open && status.aberta === false, delay };
}

export function catalogLifetime() {
  return Math.min(60_000, Math.max(15_000, closedUntil - Date.now()));
}

export function invalidateStore() {
  revision++;
  checkAfter = 0;
  closedUntil = 0;
  statusCache.clear();
  domainEvents.emit('expediente_alterado');
}

export function publicStoreStatus() {
  const version = revision;
  return statusCache.read(async () => {
    const result = { ...await storeService.status() };
    // Remove os dados administrativos da resposta pública.
    delete result.config;
    if (version === revision) {
      const { closed, delay } = operationWindow(result);
      checkAfter = Date.now() + delay;
      closedUntil = closed ? checkAfter : 0;
    }
    return result;
  });
}

// One timer per API process while an administrative panel is connected.
export function monitorStore(admin) {
  let timer;
  let generation = 0;
  function stop() {
    generation++;
    clearTimeout(timer);
  }
  async function refresh() {
    stop();
    if (!admin.sockets.size) return;
    const current = generation;
    let remaining = 0;
    let delay;
    try {
      const status = await publicStoreStatus();
      const window = operationWindow(status);
      delay = window.delay;
      if (window.closed) remaining = delay;
    } catch {
      delay = 30_000;
    }
    if (current !== generation || !admin.sockets.size) return;
    admin.emit('modo_economico', remaining);
    timer = setTimeout(refresh, delay + 100);
    timer.unref?.();
  }
  function connect(socket) {
    socket.once('disconnect', () => { if (!admin.sockets.size) stop(); });
    void refresh();
  }
  admin.on('connection', connect);
  domainEvents.on('expediente_alterado', refresh);
  return () => {
    stop();
    admin.off('connection', connect);
    domainEvents.off('expediente_alterado', refresh);
  };
}
