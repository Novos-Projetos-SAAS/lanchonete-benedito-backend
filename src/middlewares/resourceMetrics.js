import { AsyncLocalStorage } from 'node:async_hooks';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

// Só prefixos fixos e padrões registrados no Express. Nunca URL, parâmetros ou SQL.
const prefixes = new Set(['/api/v1', '/api/v1/admin', '/api/v1/auth',
  '/api/v1/agente-impressao', '/api/v1/agente-impressao/android']);

export function createResourceMetrics() {
  const context = new AsyncLocalStorage();
  const routes = new Map();
  let sql = 0;
  let httpSql = 0;
  let active = 0;
  let peak = 0;
  let cpu = process.cpuUsage();
  let start = performance.now();

  function countQuery() {
    sql++;
    const request = context.getStore();
    if (request && !request.completed) {
      request.sql++;
      httpSql++;
    }
  }

  function middleware(req, res, next) {
    const request = { sql: 0 };
    const since = performance.now();
    peak = Math.max(peak, ++active);
    function complete() {
      res.off('finish', complete);
      res.off('close', complete);
      active--;
      request.completed = true;
      const base = prefixes.has(req.baseUrl) ? req.baseUrl : '';
      const key = typeof req.route?.path === 'string'
        ? `${req.method} ${base}${req.route.path}` : req.method === 'OPTIONS' && res.statusCode === 204
          ? 'OPTIONS preflight' : 'unmatched';
      const row = routes.get(key) ?? { route: key, count: 0, failures: 0, bytes: 0, sql: 0, totalMs: 0 };
      row.count++;
      if (!res.writableFinished || res.statusCode >= 500) row.failures++;
      if (res.writableFinished && req.method !== 'HEAD' && ![204, 304].includes(res.statusCode)) {
        row.bytes += Number(res.getHeader('content-length')) || 0;
      }
      row.sql += request.sql;
      row.totalMs += performance.now() - since;
      routes.set(key, row);
    }
    res.once('finish', complete);
    res.once('close', complete);
    context.run(request, next);
  }

  function flush() {
    const now = performance.now();
    const elapsed = now - start;
    start = now;
    const current = process.cpuUsage();
    const cpuMs = (current.user + current.system - cpu.user - cpu.system) / 1000;
    cpu = current;
    if (!routes.size && !sql && !active) return;
    const endpoints = Array.from(routes.values(), ({ totalMs, ...row }) => ({
      ...row, meanMs: Math.round(totalMs / row.count),
    }));
    const sample = { endpoints, sql, httpSql, backgroundSql: sql - httpSql, active, peak, rss: process.memoryUsage().rss,
      cpuPercent: Math.round(100 * cpuMs / Math.max(1, elapsed)) };
    routes.clear();
    sql = 0;
    httpSql = 0;
    peak = active;
    return sample;
  }
  return { middleware, countQuery, flush };
}

export const resourceMetrics = env.RESOURCE_METRICS_ENABLED ? createResourceMetrics() : null;
if (resourceMetrics) {
  setInterval(() => {
    const sample = resourceMetrics.flush() ?? {};
    sample.sockets = resourceMetrics.socketCount?.() ?? 0;
    if (sample.endpoints || sample.sockets) logger.info(sample, 'resource_metrics');
  }, 60_000).unref();
}
