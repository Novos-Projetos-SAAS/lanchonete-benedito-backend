import { createSign } from 'node:crypto';
import { env } from '../config/env.js';
import { STORE_NAME } from '../config/brand.js';
import { getDb } from '../database/connection.js';
import { OrderRepository } from '../repositories/orderRepository.js';
import { auditService } from './auditService.js';
import { AppError } from '../utils/AppError.js';
import { randomToken, sha256 } from '../utils/crypto.js';
import { sanitizeAuditPayload } from '../utils/sanitize.js';
import { formatHtmlReceipt, formatTextReceipt, formatWrappedText } from '../printing/receiptFormatter.js';
import { applyOperationalFilter, assertOperationalRelease } from '../payments/orderPaymentPolicy.js';
import { firstPrintKey, kitchenPrintState } from '../printing/kitchenPrintState.js';
import { tabService } from './tabService.js';
import { tabPaymentService } from './tabPaymentService.js';
import { tabReceiptLines } from './thermalReceiptService.js';
import { domainEvents } from '../realtime/domainEvents.js';

const DOCUMENT_PRINT_TYPES = ['TESTE', 'EXTRATO'];

export function filterOperationalPrintJobs(query, trx) {
  return query.where((eligible) => eligible
    .where((document) => document.whereIn('tipo', DOCUMENT_PRINT_TYPES).whereNull('pedido_id'))
    .orWhereExists(applyOperationalFilter(trx('pedidos').select(trx.raw('1')).whereRaw('pedidos.id = impressoes.pedido_id'))
      .where((order) => order.whereNull('pedidos.comanda_id').orWhereNot('pedidos.status', 'CANCELADO'))));
}

export async function lockPrintOrder(trx, job, { skipLocked = false, requireRelease = true } = {}) {
  if (job.pedido_id == null && DOCUMENT_PRINT_TYPES.includes(job.tipo)) return null;
  if (job.pedido_id == null) throw new AppError('Trabalho sem pedido vinculado.', 409, 'INVALID_PRINT_ORDER');
  const query = trx('pedidos').where({ id: job.pedido_id }).forUpdate();
  const order = await (skipLocked ? query.skipLocked() : query).first();
  if (!order) {
    if (skipLocked) return undefined;
    throw new AppError('Pedido nao encontrado.', 404, 'ORDER_NOT_FOUND');
  }
  if (requireRelease) assertOperationalRelease(order);
  return order;
}

export function formatPrintTest(snapshot) {
  return `${STORE_NAME.toUpperCase()}\nTESTE DE IMPRESSAO\n${new Date(snapshot.criado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}\nABCDEFGHIJKLMNOPQRSTUVWXYZ\n0123456789\n\n`;
}

export function formatPrintJobText(job, { snapshot = job.payload_snapshot, columns = 32 } = {}) {
  if (job.tipo === 'TESTE') return formatPrintTest(snapshot);
  if (job.tipo === 'EXTRATO') {
    if (!Array.isArray(snapshot?.linhas)) throw new AppError('Extrato de impressão inválido.', 409, 'INVALID_PRINT_STATEMENT');
    return formatWrappedText(snapshot.linhas, columns);
  }
  return formatTextReceipt(snapshot, { columns, secondCopy: job.tipo === 'REIMPRESSAO' });
}

async function configuredPrintDestination(trx, message, code) {
  const config = await trx('configuracoes_loja').first('metodo_impressao', 'nome_impressora');
  const destination = config?.metodo_impressao;
  const legacyReady = destination === 'AGENTE_LEGADO' && env.PRINT_AGENT_TOKEN && config.nome_impressora;
  if (destination !== 'ANDROID_BLUETOOTH' && !legacyReady) throw new AppError(message, 503, code);
  return destination;
}

const QZ_SAFE_DEFAULT_OPTIONS = Object.freeze({
  bounds: null, colorType: 'color', copies: 1, density: 0, duplex: false, fallbackDensity: null,
  interpolation: 'bicubic', jobName: null, legacy: false, margins: 0, orientation: null,
  paperThickness: null, printerTray: null, rasterize: false, rotation: 0, scaleContent: true,
  size: null, units: 'in', forceRaw: false, encoding: null, spool: null,
});

function validateQzRequest(request, text) {
  const invalid = () => { throw new AppError('Solicitacao QZ deve imprimir somente o texto do trabalho vinculado.', 422, 'INVALID_QZ_REQUEST'); };
  const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
  let value;
  try { value = JSON.parse(request); } catch { invalid(); }
  if (!exactKeys(value, ['call', 'params', 'timestamp']) || value.call !== 'print'
    || !Number.isSafeInteger(value.timestamp) || Math.abs(Date.now() - value.timestamp) > 300000
    || !exactKeys(value.params, ['printer', 'options', 'data'])
    || !exactKeys(value.params.printer, ['name']) || typeof value.params.printer.name !== 'string'
    // eslint-disable-next-line no-control-regex
    || !value.params.printer.name.trim() || value.params.printer.name.length > 200 || /[\u0000-\u001f\u007f]/.test(value.params.printer.name)
    || !value.params.options || typeof value.params.options !== 'object' || Array.isArray(value.params.options)
    || !Object.entries(value.params.options).every(([key, option]) => Object.hasOwn(QZ_SAFE_DEFAULT_OPTIONS, key) && QZ_SAFE_DEFAULT_OPTIONS[key] === option)
    || !Array.isArray(value.params.data) || value.params.data.length !== 1) invalid();
  const data = value.params.data[0];
  if (typeof data === 'string') { if (data !== text) invalid(); }
  else if (!exactKeys(data, ['type', 'format', 'flavor', 'data']) || data.type !== 'raw' || data.format !== 'command' || data.flavor !== 'plain' || data.data !== text) invalid();
  return JSON.stringify({ call: value.call, params: value.params, timestamp: value.timestamp });
}

function serializePrintJob(job) {
  if (!job) return job;
  const safe = { ...job };
  delete safe.lease_token_hash;
  return safe;
}

export class PrintingService {
  constructor(dbProvider = getDb, orders = new OrderRepository()) { this.dbProvider = dbProvider; this.orders = orders; }

  async receipt(orderId, format) {
    const order = await this.orders.detail(orderId);
    if (!order) throw new AppError('Pedido nao encontrado.', 404, 'ORDER_NOT_FOUND');
    if (order.comanda_id != null) throw new AppError('Impressao de consumo local ainda nao habilitada.', 409, 'TAB_PRINT_NOT_ENABLED');
    assertOperationalRelease(order);
    if (format === 'html') return { contentType: 'text/html; charset=utf-8', content: formatHtmlReceipt(order) };
    if (format !== 'texto') throw new AppError('Formato deve ser texto ou html.', 422, 'INVALID_RECEIPT_FORMAT');
    return { contentType: 'text/plain; charset=utf-8', content: formatTextReceipt(order) };
  }

  async chooseKitchenPrint(tabId, orderId, imprimir, context) {
    const result = await this.dbProvider().transaction(async (trx) => {
      // O bloqueio do pedido serializa as escolhas do garçom e do admin.
      const order = await this.orders.detail(orderId, trx, true);
      if (!order?.comanda_id || String(order.comanda_id) !== tabId) {
        throw new AppError('Pedido nao encontrado na comanda.', 404, 'TAB_ORDER_NOT_FOUND');
      }
      const dedupKey = firstPrintKey(order.id);
      const existing = await trx('impressoes').where({ dedup_key: dedupKey }).first('status', 'resultado');
      if (existing || order.impressao_cozinha_dispensada_em) {
        if (Boolean(existing) !== imprimir) {
          throw new AppError('A escolha de impressão deste pedido já foi registrada.', 409, 'KITCHEN_PRINT_ALREADY_DECIDED');
        }
        return { impressao_cozinha: kitchenPrintState(order, existing), idempotent_replay: true };
      }
      if (!['PENDENTE', 'EM_PREPARO', 'PRONTO_PARA_RETIRADA'].includes(order.status)) {
        throw new AppError('O pedido saiu da fila da cozinha.', 409, 'KITCHEN_PRINT_ORDER_INACTIVE');
      }
      assertOperationalRelease(order);
      if (!imprimir) {
        await trx('pedidos').where({ id: order.id }).update({ impressao_cozinha_dispensada_em: trx.fn.now() });
        await tabService.record(trx, context, 'comanda', tabId, 'DISPENSAR_IMPRESSAO', { pedido_id: order.id });
        return { impressao_cozinha: 'DISPENSADA' };
      }

      const destination = await configuredPrintDestination(trx, 'A impressora da cozinha ainda não está configurada.', 'KITCHEN_PRINTER_UNAVAILABLE');
      const table = await trx('comandas as c').leftJoin('mesas as m', 'm.id', 'c.mesa_id').where('c.id', tabId).first('m.numero as mesa_numero');
      const [job] = await trx('impressoes').insert({
        pedido_id: order.id, tipo: 'COMANDA', origem: 'MANUAL', destino: destination, status: 'PENDENTE',
        dedup_key: dedupKey, disponivel_em: trx.fn.now(), solicitado_por_usuario_id: context.user.id,
        payload_snapshot: { ...order, mesa_numero_lancamento: table?.mesa_numero ?? null },
      }).returning('id');
      await tabService.record(trx, context, 'comanda', tabId, 'SOLICITAR_IMPRESSAO', { pedido_id: order.id, impressao_id: job.id });
      return { impressao_cozinha: 'NA_FILA' };
    });
    if (!result.idempotent_replay) domainEvents.emit('atendimento_atualizado', { comanda_id: tabId });
    return result;
  }

  async requestTabStatement(tabId, key, context) {
    const dedupKey = `extrato:${tabId}:${context.user.id}:${sha256(key)}`;
    const result = await this.dbProvider().transaction(async (trx) => {
      const existingJob = () => trx('impressoes').where({ dedup_key: dedupKey }).first('id', 'status');
      const previous = await existingJob();
      if (previous) return { ...previous, idempotent_replay: true };

      const statement = await tabPaymentService.statement(tabId, trx);
      const destination = await configuredPrintDestination(trx, 'Configure a impressora em Impressões para enviar o extrato.', 'STATEMENT_PRINTER_UNAVAILABLE');
      const [inserted] = await trx('impressoes').insert({
        pedido_id: null, tipo: 'EXTRATO', origem: 'MANUAL', destino: destination, status: 'PENDENTE',
        dedup_key: dedupKey, disponivel_em: trx.fn.now(), solicitado_por_usuario_id: context.user.id,
        payload_snapshot: { comanda_id: tabId, linhas: tabReceiptLines(statement) },
      }).onConflict('dedup_key').ignore().returning(['id', 'status']);
      if (!inserted) {
        const job = await existingJob();
        if (!job) throw new AppError('Não foi possível confirmar a impressão.', 409, 'PRINT_REQUEST_CONFLICT');
        return { ...job, idempotent_replay: true };
      }

      await tabService.record(trx, context, 'comanda', tabId, 'SOLICITAR_IMPRESSAO_EXTRATO', { impressao_id: inserted.id });
      return inserted;
    });
    if (!result.idempotent_replay) domainEvents.emit('impressao_disponivel', { job_id: result.id });
    return result;
  }

  async request(orderId, context, idempotencyKey) {
    if (idempotencyKey !== undefined && !/^[A-Za-z0-9._:-]{16,200}$/.test(idempotencyKey)) {
      throw new AppError('Idempotency-Key invalida (16 a 200 caracteres seguros).', 400, 'INVALID_IDEMPOTENCY_KEY');
    }
    const db = this.dbProvider();
    return db.transaction(async (trx) => {
      const order = await this.orders.detail(orderId, trx, true);
      if (!order) throw new AppError('Pedido nao encontrado.', 404, 'ORDER_NOT_FOUND');
      if (order.comanda_id != null) throw new AppError('Impressao de consumo local ainda nao habilitada.', 409, 'TAB_PRINT_NOT_ENABLED');
      assertOperationalRelease(order);
      const config = await trx('configuracoes_loja').first('metodo_impressao');
      const destination = config?.metodo_impressao === 'ANDROID_BLUETOOTH' ? 'ANDROID_BLUETOOTH' : 'AGENTE_LEGADO';
      const dedupKey = `reimpressao:${order.id}:${context.user.id}:${sha256(idempotencyKey ?? randomToken())}`;
      const [inserted] = await trx('impressoes').insert({
        pedido_id: order.id, tipo: 'REIMPRESSAO', origem: 'MANUAL', destino: destination, status: 'PENDENTE',
        dedup_key: dedupKey, disponivel_em: trx.fn.now(), payload_snapshot: { ...sanitizeAuditPayload(order), segunda_via: true },
        solicitado_por_usuario_id: context.user.id,
      }).onConflict('dedup_key').ignore().returning('*');
      const job = inserted ?? await trx('impressoes').where({ dedup_key: dedupKey, pedido_id: order.id, solicitado_por_usuario_id: context.user.id }).first();
      if (!job) throw new AppError('Nao foi possivel confirmar a solicitacao.', 409, 'PRINT_REQUEST_CONFLICT');
      if (inserted) await auditService.registrar({ trx, usuarioId: context.user.id, acao: 'IMPRESSAO.SOLICITAR', descricao: 'Impressao manual solicitada', recursoTipo: 'impressao', recursoId: job.id, ...context, payload: { pedido_id: orderId } });
      return {
        ...serializePrintJob(job), ...(!inserted && { idempotent_replay: true }),
        agente_configurado: job.destino === 'ANDROID_BLUETOOTH' || Boolean(env.PRINT_AGENT_TOKEN),
        aviso: job.destino === 'AGENTE_LEGADO' && !env.PRINT_AGENT_TOKEN ? 'sem agente configurado' : null,
      };
    });
  }

  async list({ page = 1, limit = 10, status }) {
    const db = this.dbProvider(); const query = db('impressoes'); if (status) query.where({ status });
    const [{ total }] = await query.clone().count('* as total');
    const items = (await query.select('*').orderBy([{ column: 'criado_em', order: 'desc' }, { column: 'id', order: 'desc' }]).limit(limit).offset((page - 1) * limit)).map(serializePrintJob);
    return { items, total: Number(total), agente_configurado: Boolean(env.PRINT_AGENT_TOKEN) };
  }

  async detail(id) { const job = await this.dbProvider()('impressoes').where({ id }).first(); if (!job) throw new AppError('Impressao nao encontrada.', 404, 'PRINT_NOT_FOUND'); return { ...serializePrintJob(job), agente_configurado: Boolean(env.PRINT_AGENT_TOKEN) }; }

  async next() {
    const db = this.dbProvider();
    await db('impressoes').where({ destino: 'AGENTE_LEGADO', status: 'EM_PROCESSAMENTO' }).where('lease_ate', '<=', db.fn.now())
      .update({ status: 'RESULTADO_INDETERMINADO', resultado: 'RESULTADO_INDETERMINADO', lease_ate: null, lease_token_hash: null, ultimo_erro: 'Lease legada expirou apos entrega; repeticao automatica bloqueada', atualizado_em: db.fn.now() });
    return db.transaction(async (trx) => {
      const candidate = await filterOperationalPrintJobs(trx('impressoes').where({ destino: 'AGENTE_LEGADO', status: 'PENDENTE' }), trx)
        .where('disponivel_em', '<=', trx.fn.now()).where('tentativas', '<', env.PRINT_MAX_ATTEMPTS).orderBy('criado_em').first();
      if (!candidate) return null;
      let current;
      try { current = await lockPrintOrder(trx, candidate, { skipLocked: true }); }
      catch (error) { if (error.code === 'ORDER_PAYMENT_PENDING') return null; throw error; }
      if (current === undefined) return null;
      const job = await trx('impressoes').where({ id: candidate.id, destino: 'AGENTE_LEGADO', status: 'PENDENTE' }).forUpdate().skipLocked().first();
      if (!job) return null;
      if (String(job.pedido_id) !== String(candidate.pedido_id) || job.tipo !== candidate.tipo) throw new AppError('Vinculo do trabalho alterado.', 409, 'INVALID_PRINT_ORDER');
      const leaseToken = randomToken(32);
      const leaseUntil = new Date(Date.now() + env.PRINT_LEASE_SECONDS * 1000);
      const [reserved] = await trx('impressoes').where({ id: job.id }).update({ status: 'EM_PROCESSAMENTO', tentativas: job.tentativas + 1, lease_ate: leaseUntil, lease_token_hash: sha256(leaseToken), atualizado_em: trx.fn.now() }).returning('*');
      const snapshot = DOCUMENT_PRINT_TYPES.includes(job.tipo) || job.payload_snapshot?.itens ? job.payload_snapshot : await this.orders.detail(job.pedido_id, trx);
      const text = formatPrintJobText(job, { snapshot });
      return { id: reserved.id, pedido_id: reserved.pedido_id, tentativa: reserved.tentativas, lease_token: leaseToken, lease_ate: leaseUntil, formato: 'texto', conteudo: text };
    });
  }

  async ack(id, data) {
    const db = this.dbProvider();
    return db.transaction(async (trx) => {
      const job = await trx('impressoes').where({ id, destino: 'AGENTE_LEGADO' }).forUpdate().first();
      if (!job) throw new AppError('Impressao nao encontrada.', 404, 'PRINT_NOT_FOUND');
      if (job.status !== 'EM_PROCESSAMENTO' || !job.lease_token_hash || job.lease_token_hash !== sha256(data.lease_token) || new Date(job.lease_ate) < new Date()) throw new AppError('Lease invalida ou expirada.', 409, 'INVALID_PRINT_LEASE');
      const status = data.sucesso ? 'CONCLUIDA' : 'RESULTADO_INDETERMINADO';
      const [updated] = await trx('impressoes').where({ id }).update({ status, resultado: data.sucesso ? 'ENVIADO' : 'RESULTADO_INDETERMINADO', lease_ate: null, lease_token_hash: null, ultimo_erro: data.sucesso ? null : data.erro ?? 'Falha legada apos entrega; repeticao automatica bloqueada', concluido_em: data.sucesso ? trx.fn.now() : null, atualizado_em: trx.fn.now() }).returning('*');
      return serializePrintJob(updated);
    });
  }

  qzConfiguration() { return { habilitado: env.QZ_ENABLED && Boolean(env.QZ_PRIVATE_KEY && env.QZ_CERTIFICATE), certificado_disponivel: Boolean(env.QZ_CERTIFICATE) }; }
  qzCertificate() { if (!env.QZ_ENABLED || !env.QZ_CERTIFICATE) throw new AppError('QZ Tray nao configurado.', 503, 'QZ_DISABLED'); return env.QZ_CERTIFICATE; }
  qzSign(data) {
    if (!env.QZ_ENABLED || !env.QZ_PRIVATE_KEY || !env.QZ_CERTIFICATE) throw new AppError('Assinatura QZ nao configurada.', 503, 'QZ_DISABLED');
    return this.dbProvider().transaction(async (trx) => {
      const candidate = await trx('impressoes').where({ id: data.job_id }).first();
      if (!candidate) throw new AppError('Impressao nao encontrada.', 404, 'PRINT_NOT_FOUND');
      const current = await lockPrintOrder(trx, candidate);
      const job = await trx('impressoes').where({ id: candidate.id, status: 'PENDENTE' }).forUpdate().first();
      if (!job || String(job.pedido_id) !== String(candidate.pedido_id) || job.tipo !== candidate.tipo
        || (job.tipo !== 'TESTE' && job.destino !== 'AGENTE_LEGADO')) throw new AppError('Trabalho indisponivel para QZ.', 409, 'INVALID_PRINT_JOB');
      const snapshot = DOCUMENT_PRINT_TYPES.includes(job.tipo) || job.payload_snapshot?.itens ? job.payload_snapshot : current;
      const text = formatPrintJobText(job, { snapshot });
      const request = validateQzRequest(data.request, text);
      const signer = createSign('RSA-SHA512'); signer.update(sha256(request)); signer.end();
      const signature = signer.sign(env.QZ_PRIVATE_KEY, 'base64');
      await trx('impressoes').where({ id: job.id }).update({ status: 'RESULTADO_INDETERMINADO', resultado: 'RESULTADO_INDETERMINADO', envio_iniciado_em: trx.fn.now(), lease_ate: null, lease_token_hash: null, ultimo_erro: 'Assinatura QZ emitida; confirmacao fisica indisponivel', atualizado_em: trx.fn.now() });
      return signature;
    });
  }
}

export const printingService = new PrintingService();
