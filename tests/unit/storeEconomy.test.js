import { EventEmitter } from 'node:events';
import { DateTime } from 'luxon';
import { afterEach, expect, it, vi } from 'vitest';
import { storeService } from '../../src/services/storeService.js';
import { offHoursBatch } from '../../src/workers/offHoursBatch.js';
import { InfinitepayRepository } from '../../src/repositories/infinitepayRepository.js';
import { isOffHours, catalogLifetime, invalidateStore, monitorStore, operationWindow, publicStoreStatus } from '../../src/services/storeEconomy.js';

const monday = { dia_semana: 1, hora_inicio: '17:00', hora_fim: '00:00' };
const automatic = { aberta: false, modo_operacao: 'AUTOMATICO', horarios: [monday] };
const local = (time) => DateTime.fromISO(time, { zone: 'America/Sao_Paulo' });
let stop;

afterEach(() => {
  stop?.();
  invalidateStore();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('respeita o relógio de São Paulo, meia-noite, folga e turnos noturnos', () => {
  expect(operationWindow(automatic, DateTime.fromISO('2026-12-21T19:59:30Z'))).toEqual({ closed: true, delay: 30_000 });
  expect(operationWindow(automatic, local('2026-12-21T17:00')).closed).toBe(false);
  expect(operationWindow({ ...automatic, aberta: true }, local('2026-12-21T23:59')).delay).toBe(60_000);
  expect(operationWindow(automatic, local('2026-12-22T00:00')).closed).toBe(true);
  expect(operationWindow(automatic, local('2026-12-22T18:00')).closed).toBe(true);
  const overnight = { ...automatic, horarios: [{ ...monday, hora_fim: '02:00' }] };
  expect(operationWindow(overnight, local('2026-12-22T01:59')).closed).toBe(false);
  expect(operationWindow(overnight, local('2026-12-22T02:00')).closed).toBe(true);
});

it('prioriza o modo manual e desativa economia quando faltam dados', () => {
  expect(operationWindow({ ...automatic, modo_operacao: 'ABERTO_MANUAL', aberta: true }).closed).toBe(false);
  expect(operationWindow({ ...automatic, modo_operacao: 'FECHADO_MANUAL' }, local('2026-12-21T18:00')).closed).toBe(true);
  expect(operationWindow({}).closed).toBe(false);
});

it('compartilha o monitor e reativa o painel na abertura, edição ou falha', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(local('2026-12-21T16:59:30').toJSDate());
  const status = vi.spyOn(storeService, 'status').mockResolvedValue(automatic);
  const admin = Object.assign(new EventEmitter(), { sockets: new Set() });
  const signal = vi.fn();
  admin.on('modo_economico', signal);
  stop = monitorStore(admin);
  const clients = [new EventEmitter(), new EventEmitter()];
  expect(status).not.toHaveBeenCalled();
  for (const client of clients) {
    admin.sockets.add(client);
    admin.emit('connection', client);
  }
  await vi.advanceTimersByTimeAsync(0);
  expect(status).toHaveBeenCalledTimes(1);
  expect(signal).toHaveBeenLastCalledWith(30_000);
  expect(catalogLifetime()).toBe(30_000);
  status.mockResolvedValue({ ...automatic, aberta: true });
  await vi.advanceTimersByTimeAsync(30_100);
  expect(signal).toHaveBeenLastCalledWith(0);
  expect(catalogLifetime()).toBe(15_000);
  status.mockResolvedValue({ ...automatic, modo_operacao: 'FECHADO_MANUAL' });
  invalidateStore();
  await vi.advanceTimersByTimeAsync(0);
  expect(signal).toHaveBeenLastCalledWith(300_000);
  expect(catalogLifetime()).toBe(60_000);
  status.mockRejectedValue(new Error('offline'));
  invalidateStore();
  await vi.advanceTimersByTimeAsync(0);
  expect(signal).toHaveBeenLastCalledWith(0);
  expect(catalogLifetime()).toBe(15_000);
  for (const client of clients) {
    admin.sockets.delete(client);
    client.emit('disconnect');
  }
  expect(vi.getTimerCount()).toBe(0);
});

it('ignora uma leitura antiga concluída após alteração administrativa', async () => {
  const old = Promise.withResolvers();
  vi.spyOn(storeService, 'status').mockReturnValueOnce(old.promise);
  const read = publicStoreStatus();
  await Promise.resolve();
  invalidateStore();
  old.resolve({ ...automatic, modo_operacao: 'FECHADO_MANUAL' });
  await read;
  expect(catalogLifetime()).toBe(15_000);
});

it('sem painel, verifica o horário em segundo plano e mantém os workers ativos na abertura', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(local('2026-12-21T16:59:30').toJSDate());
  const status = vi.spyOn(storeService, 'status').mockResolvedValue(automatic);
  invalidateStore();
  expect(isOffHours()).toBe(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(isOffHours()).toBe(true);
  expect(status).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(isOffHours()).toBe(false);
});

it('só pula o lote com fechamento e fila comprovadamente vazia', async () => {
  const run = vi.fn().mockResolvedValue(true);
  const raw = vi.fn().mockResolvedValueOnce({ rows: [{ pending: false }] })
    .mockResolvedValueOnce({ rows: [{ pending: true }] })
    .mockResolvedValueOnce({ rows: [] }).mockRejectedValueOnce(new Error('offline'));
  const repo = new InfinitepayRepository({ raw });
  const probe = () => repo.hasPendingWork();
  expect(await offHoursBatch(run, probe, false)).toBe(true);
  expect(raw).not.toHaveBeenCalled();
  expect(await offHoursBatch(run, probe, true)).toBe(false);
  expect(raw).toHaveBeenCalledOnce();
  expect(run).toHaveBeenCalledOnce();
  for (let i = 0; i < 3; i++) expect(await offHoursBatch(run, probe, true)).toBe(true);
  expect(run).toHaveBeenCalledTimes(4);
});
