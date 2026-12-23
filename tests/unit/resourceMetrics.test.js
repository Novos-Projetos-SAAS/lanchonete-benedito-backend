import { EventEmitter } from 'node:events';
import { expect, it } from 'vitest';
import { createResourceMetrics } from '../../src/middlewares/resourceMetrics.js';

function response() {
  return Object.assign(new EventEmitter(), {
    statusCode: 200, writableFinished: true, getHeader: () => '100',
  });
}

it('agrega por padrão sem identificar clientes e separa SQL concorrente e de workers', async () => {
  const metrics = createResourceMetrics();
  const jobs = [1, 2].map((count) => {
    const req = { method: 'GET', route: { path: '/orders/:id' },
      baseUrl: count === 1 ? '/api/v1' : '/api/v1/admin', url: '/orders/secret?token=secret' };
    const res = response();
    let job;
    metrics.middleware(req, res, () => {
      job = Promise.resolve().then(() => {
        for (let i = 0; i < count; i++) metrics.countQuery('secret');
        res.emit('finish');
        res.emit('close');
      });
    });
    return job;
  });
  metrics.countQuery('secret');
  await Promise.all(jobs);
  const result = metrics.flush();
  expect(result).toMatchObject({ sql: 4, httpSql: 3, backgroundSql: 1, peak: 2, active: 0, endpoints: [
    { route: 'GET /api/v1/orders/:id', sql: 1, bytes: 100, count: 1 },
    { route: 'GET /api/v1/admin/orders/:id', sql: 2, bytes: 100, count: 1 },
  ] });
  expect(JSON.stringify(result)).not.toContain('secret');
  expect(metrics.flush()).toBeUndefined();
});

it('não conta corpo em HEAD, 304 ou desconexão e preserva requisições em andamento', () => {
  const metrics = createResourceMetrics();
  for (const method of ['HEAD', 'GET', 'POST']) {
    const res = response();
    metrics.middleware({ method, baseUrl: '/secret' }, res, () => {});
    if (method === 'HEAD') expect(metrics.flush()).toMatchObject({ active: 1, peak: 1 });
    if (method === 'GET') res.statusCode = 304;
    if (method === 'POST') res.writableFinished = false;
    res.emit('close');
  }
  expect(metrics.flush()).toMatchObject({ active: 0, endpoints: [
    { route: 'unmatched', count: 3, bytes: 0, failures: 1 },
  ] });
});

it('separa preflight sem registrar URLs e conta trabalho após a resposta como interno', () => {
  const metrics = createResourceMetrics();
  const res = response();
  res.statusCode = 204;
  metrics.middleware({ method: 'OPTIONS', url: '/secret' }, res, () => {
    res.emit('finish');
    metrics.countQuery();
  });
  expect(metrics.flush()).toMatchObject({ sql: 1, httpSql: 0, backgroundSql: 1,
    endpoints: [{ route: 'OPTIONS preflight', sql: 0 }] });
});
