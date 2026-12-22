




import { resourceMetrics } from './middlewares/resourceMetrics.js';
import http from 'node:http';
import { app } from './app.js';
import { env, validateRuntimeEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { closeDb } from './database/connection.js';
import { attachSocket } from './realtime/socket.js';
import { startPushWorker, stopPushWorker } from './notifications/pushWorker.js';
import { startInfinitepayWorkers, stopInfinitepayWorkers } from './workers/infinitepayWorkers.js';

validateRuntimeEnv();
const server = http.createServer(app);
const io = attachSocket(server);
if (resourceMetrics) resourceMetrics.socketCount = () => io.engine.clientsCount;
startPushWorker();
startInfinitepayWorkers();

server.listen(env.PORT, env.NODE_ENV !== 'production' && process.env.BENEDITO_LOCAL_HOMOLOGACAO === 'true' ? '127.0.0.1' : undefined, () => logger.info({ port: env.PORT }, 'API iniciada'));

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  logger.info({ signal }, 'Encerrando API');
  setTimeout(() => process.exit(1), 25000).unref();
  try {
    await Promise.all([stopPushWorker(), stopInfinitepayWorkers(), io.close()]);
    await closeDb();
    process.exit(0);
  } catch {
    logger.error('Falha ao encerrar API');
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
