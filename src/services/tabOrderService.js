import { TabRepository } from '../repositories/tabRepository.js';
import { OrderRepository } from '../repositories/orderRepository.js';
import { CatalogRepository } from '../repositories/catalogRepository.js';
import { tabService, assertMutableTab } from './tabService.js';
import { priceItems } from './orderPricingService.js';
import { createOnce } from './orderAttempt.js';
import { sha256, trackingCode } from '../utils/crypto.js';
import { centsToDecimal, decimalToCents } from '../utils/money.js';
import { normalizeText } from '../utils/sanitize.js';
import { AppError } from '../utils/AppError.js';
import { orderReleaseService, enqueueDomainEvent } from './orderReleaseService.js';
import { domainOutboxService } from './domainOutboxService.js';
import { domainEvents } from '../realtime/domainEvents.js';

export const NEXT_LOCAL_STATUS = Object.freeze({ PENDENTE: 'EM_PREPARO', EM_PREPARO: 'PRONTO_PARA_RETIRADA', PRONTO_PARA_RETIRADA: 'ENTREGUE' });
export function assertLocalTransition(current, next) {
  if (!next || NEXT_LOCAL_STATUS[current] !== next) throw new AppError('Transicao de producao invalida.', 409, 'TAB_ORDER_STATUS_INVALID');
}

export class TabOrderService {
  constructor({ tabs = new TabRepository(), orders = new OrderRepository(), catalog = new CatalogRepository(), audit = tabService, once = createOnce, release = orderReleaseService, outbox = domainOutboxService, enqueue = enqueueDomainEvent } = {}) {
    Object.assign(this, { tabs, orders, catalog, audit, once, release, outbox, enqueue });
  }

  async list(id, filters) {
    if (!await this.tabs.tab(id)) throw new AppError('Comanda nao encontrada.', 404, 'TAB_NOT_FOUND');
    return this.tabs.listOrders(id, filters);
  }

  async detail(id, pedidoId) {
    const order = await this.orders.detail(pedidoId);
    if (!order || String(order.comanda_id) !== id) throw new AppError('Pedido nao encontrado na comanda.', 404, 'TAB_ORDER_NOT_FOUND');
    return order;
  }

  async recalculate(tab, trx) {
    const total = centsToDecimal(decimalToCents(await this.tabs.totalFromOrders(tab.id, trx)));
    const updated = await this.tabs.updateTab(tab, { total }, trx);
    if (!updated) throw new AppError('Comanda alterada.', 409, 'TAB_VERSION_CONFLICT');
    return updated;
  }

  async create(id, input, context) {
    const { chave, versao, ...payload } = input;
    const userId = context.user.id;
    const identity = {
      chave: `comandas/pedidos/${userId}/${id}/${sha256(chave)}`,
      endpoint: `/api/v1/admin/comandas/${id}/pedidos`,
      expira_em: new Date(Date.now() + 24 * 60 * 60 * 1000),
    };
    const result = await this.tabs.database.transaction((trx) => this.once(trx, identity, { versao, ...payload }, async () => {
      const tab = await this.tabs.tab(id, trx, true);
      assertMutableTab(tab, versao);
      const productIds = [...new Set(payload.itens.map((item) => item.produto_id))];
      const catalog = await this.catalog.catalogForPricing(productIds, null, trx);
      const priced = priceItems(payload.itens, catalog);
      const total = centsToDecimal(priced.subtotalCents);
      const order = await this.orders.insertOrder({
        comanda_id: id, codigo_acompanhamento: trackingCode(), canal_pedido: 'PAINEL',
        cliente_nome: tab.cliente_nome || `Comanda #${tab.id}`, cliente_telefone: null,
        tipo_entrega: 'CONSUMO_LOCAL', metodo_pagamento_id: null, metodo_pagamento_nome_snapshot: null,
        fluxo_pagamento: 'TRADICIONAL', status: 'PENDENTE', status_pagamento: 'PENDENTE',
        subtotal: total, taxa_entrega: '0.00', desconto: '0.00', total,
        precisa_troco: false, observacoes: normalizeText(payload.observacoes) || null, criado_por_usuario_id: userId,
      }, trx);
      await this.orders.insertItems(order.id, priced.items, trx);
      await this.orders.addHistory({ pedido_id: order.id, status_anterior: null, status_novo: 'PENDENTE', usuario_id: userId, origem: 'PAINEL', motivo: 'Lancamento de comanda' }, trx);
      const updated = await this.recalculate(tab, trx);
      await this.audit.record(trx, context, 'comanda', id, 'LANCAR_PEDIDO', { pedido_id: order.id, total_pedido: total, total_comanda: updated.total });
      await this.release.release(trx, order, null);
      return { pedido_id: order.id, comanda_id: id, total_pedido: total, total_comanda: updated.total, versao: updated.versao };
    }));
    await this.outbox.flush();
    return result;
  }

  kitchen(filters) { return this.tabs.kitchen(filters); }

  async changeStatus(id, pedidoId, input, context) {
    const result = await this.tabs.database.transaction(async (trx) => {
      const tab = await this.tabs.tab(id, trx, true);
      assertMutableTab(tab, input.versao);
      const order = await this.orders.detail(pedidoId, trx, true);
      if (!order || String(order.comanda_id) !== id) throw new AppError('Pedido nao encontrado na comanda.', 404, 'TAB_ORDER_NOT_FOUND');
      if (order.versao !== input.versao_pedido) throw new AppError('Pedido alterado.', 409, 'ORDER_VERSION_CONFLICT');
      assertLocalTransition(order.status, input.status);
      const updated = await this.orders.updateOrder(pedidoId, order.versao, { status: input.status }, trx);
      if (!updated) throw new AppError('Pedido alterado.', 409, 'ORDER_VERSION_CONFLICT');
      await this.orders.addHistory({ pedido_id: pedidoId, status_anterior: order.status, status_novo: input.status, usuario_id: context.user.id, origem: 'PAINEL', motivo: 'Producao local' }, trx);
      await this.audit.record(trx, context, 'comanda', id, 'STATUS_PEDIDO', { pedido_id: pedidoId, anterior: order.status, novo: input.status });
      await this.enqueue(trx, pedidoId, 'atendimento_atualizado', `pedido:${pedidoId}:producao:${updated.versao}`, { comanda_id: id });
      return { pedido_id: pedidoId, comanda_id: id, status: updated.status, versao_pedido: updated.versao };
    });
    await this.outbox.flush();
    return result;
  }

  async cancel(id, pedidoId, input, context) {
    const result = await this.tabs.database.transaction(async (trx) => {
      const tab = await this.tabs.tab(id, trx, true);
      assertMutableTab(tab, input.versao);
      const order = await this.orders.detail(pedidoId, trx, true);
      if (!order || String(order.comanda_id) !== id) throw new AppError('Pedido nao encontrado na comanda.', 404, 'TAB_ORDER_NOT_FOUND');
      if (order.versao !== input.versao_pedido) throw new AppError('Pedido alterado.', 409, 'ORDER_VERSION_CONFLICT');
      if (!['PENDENTE', 'EM_PREPARO', 'PRONTO_PARA_RETIRADA'].includes(order.status) || order.status_pagamento !== 'PENDENTE') throw new AppError('Pedido nao pode ser cancelado.', 409, 'TAB_ORDER_NOT_CANCELABLE');
      const jobs = await trx('impressoes').where({ pedido_id: pedidoId }).select('id', 'status').forUpdate();
      if (jobs.some((job) => ['PENDENTE', 'EM_PROCESSAMENTO'].includes(job.status))) throw new AppError('Existe impressao pendente ou em processamento. Resolva a fila antes de cancelar.', 409, 'TAB_ORDER_PRINT_PENDING');
      if ((jobs.length || order.status !== 'PENDENTE') && input.cozinha_ciente !== true) throw new AppError('Confirme que a cozinha foi avisada e que a producao foi interrompida.', 409, 'TAB_ORDER_KITCHEN_ACK_REQUIRED');
      const updatedOrder = await this.orders.updateOrder(pedidoId, order.versao, { status: 'CANCELADO', motivo_cancelamento: input.motivo, cancelado_em: trx.fn.now() }, trx);
      if (!updatedOrder) throw new AppError('Pedido alterado.', 409, 'ORDER_VERSION_CONFLICT');
      await this.orders.addHistory({ pedido_id: pedidoId, status_anterior: order.status, status_novo: 'CANCELADO', usuario_id: context.user.id, origem: 'PAINEL', motivo: input.motivo }, trx);
      const updated = await this.recalculate(tab, trx);
      await this.audit.record(trx, context, 'comanda', id, 'CANCELAR_PEDIDO', { pedido_id: pedidoId, motivo: input.motivo, cozinha_ciente: input.cozinha_ciente === true, total_comanda: updated.total });
      return { pedido_id: pedidoId, comanda_id: id, total_comanda: updated.total, versao: updated.versao, status: updatedOrder.status };
    });
    domainEvents.emit('atendimento_atualizado', { comanda_id: id });
    return result;
  }
}

export const tabOrderService = new TabOrderService();
