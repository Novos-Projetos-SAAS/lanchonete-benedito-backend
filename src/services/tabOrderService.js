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

export class TabOrderService {
  constructor({ tabs = new TabRepository(), orders = new OrderRepository(), catalog = new CatalogRepository(), audit = tabService, once = createOnce } = {}) {
    Object.assign(this, { tabs, orders, catalog, audit, once });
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
    return this.tabs.database.transaction((trx) => this.once(trx, identity, { versao, ...payload }, async () => {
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
      // Producao e impressao serao liberadas apenas na proxima etapa.
      return { pedido_id: order.id, comanda_id: id, total_pedido: total, total_comanda: updated.total, versao: updated.versao };
    }));
  }

  async cancel(id, pedidoId, input, context) {
    return this.tabs.database.transaction(async (trx) => {
      const tab = await this.tabs.tab(id, trx, true);
      assertMutableTab(tab, input.versao);
      const order = await this.orders.detail(pedidoId, trx, true);
      if (!order || String(order.comanda_id) !== id) throw new AppError('Pedido nao encontrado na comanda.', 404, 'TAB_ORDER_NOT_FOUND');
      if (order.versao !== input.versao_pedido) throw new AppError('Pedido alterado.', 409, 'ORDER_VERSION_CONFLICT');
      if (order.status !== 'PENDENTE' || order.status_pagamento !== 'PENDENTE') throw new AppError('Pedido nao pode ser cancelado.', 409, 'TAB_ORDER_NOT_CANCELABLE');
      if (await trx('impressoes').where({ pedido_id: pedidoId }).first('id')) throw new AppError('Pedido ja possui impressao. Exige fluxo de cancelamento da producao.', 409, 'TAB_ORDER_PRINTED');
      const updatedOrder = await this.orders.updateOrder(pedidoId, order.versao, { status: 'CANCELADO', motivo_cancelamento: input.motivo, cancelado_em: trx.fn.now() }, trx);
      if (!updatedOrder) throw new AppError('Pedido alterado.', 409, 'ORDER_VERSION_CONFLICT');
      await this.orders.addHistory({ pedido_id: pedidoId, status_anterior: order.status, status_novo: 'CANCELADO', usuario_id: context.user.id, origem: 'PAINEL', motivo: input.motivo }, trx);
      const updated = await this.recalculate(tab, trx);
      await this.audit.record(trx, context, 'comanda', id, 'CANCELAR_PEDIDO', { pedido_id: pedidoId, motivo: input.motivo, total_comanda: updated.total });
      return { pedido_id: pedidoId, comanda_id: id, total_comanda: updated.total, versao: updated.versao, status: updatedOrder.status };
    });
  }
}

export const tabOrderService = new TabOrderService();
