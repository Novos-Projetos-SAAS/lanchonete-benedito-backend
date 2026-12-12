import { TabRepository } from '../repositories/tabRepository.js';
import { OrderRepository } from '../repositories/orderRepository.js';
import { CatalogRepository } from '../repositories/catalogRepository.js';
import { tabService, assertMutableTab } from './tabService.js';
import { priceItems, pricingProductIds } from './orderPricingService.js';
import { createOnce } from './orderAttempt.js';
import { sha256, trackingCode } from '../utils/crypto.js';
import { addCents, centsToDecimal, decimalToCents, multiplyCents } from '../utils/money.js';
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
      const productIds = pricingProductIds(payload.itens);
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

  // Não alterar snapshots: cancelar o lançamento original e criar a parte restante
  // com preços históricos, em uma única transação. Somente antes da produção/impressão.
  async cancelItem(id, pedidoId, input, context) {
    const result = await this.tabs.database.transaction(async (trx) => {
      const tab = await this.tabs.tab(id, trx, true);
      assertMutableTab(tab, input.versao);
      const order = await this.orders.detail(pedidoId, trx, true);
      if (!order || String(order.comanda_id) !== id) throw new AppError('Pedido nao encontrado na comanda.', 404, 'TAB_ORDER_NOT_FOUND');
      if (order.versao !== input.versao_pedido) throw new AppError('Pedido alterado.', 409, 'ORDER_VERSION_CONFLICT');
      if (order.status !== 'PENDENTE' || order.status_pagamento !== 'PENDENTE') throw new AppError('Cancelamento parcial permitido somente antes da producao.', 409, 'TAB_PARTIAL_STATE');
      const jobs = await trx('impressoes').where({ pedido_id: pedidoId }).select('id').forUpdate();
      if (jobs.length) throw new AppError('Pedido com impressao registrada. Use o cancelamento completo com ciencia da cozinha.', 409, 'TAB_PARTIAL_PRINTED');
      const target = order.itens.find(item => String(item.id) === input.item_id);
      if (!target || input.quantidade < 1 || input.quantidade > target.quantidade) throw new AppError('Quantidade indisponivel para cancelar.', 422, 'TAB_PARTIAL_QUANTITY');
      const items = order.itens.flatMap(item => {
        const quantity = item.quantidade - (String(item.id) === input.item_id ? input.quantidade : 0);
        if (!quantity) return [];
        return [{
          produto_id: item.produto_id, produto_nome_snapshot: item.produto_nome_snapshot,
          segundo_sabor_id: item.segundo_sabor_id, segundo_sabor_nome_snapshot: item.segundo_sabor_nome_snapshot,
          categoria_nome_snapshot: item.categoria_nome_snapshot, tipo_produto_snapshot: item.tipo_produto_snapshot,
          quantidade: quantity, preco_base_snapshot: item.preco_base_snapshot,
          preco_unitario: item.preco_unitario, subtotal: centsToDecimal(multiplyCents(decimalToCents(item.preco_unitario), quantity)),
          tipo_pao_id: item.tipo_pao_id, tipo_pao_nome_snapshot: item.tipo_pao_nome_snapshot, acrescimo_pao_snapshot: item.acrescimo_pao_snapshot,
          observacoes: item.observacoes,
          adicionais: item.adicionais.map(extra => ({
            adicional_id: extra.adicional_id, nome_snapshot: extra.nome_snapshot, quantidade_por_unidade: extra.quantidade_por_unidade,
            preco_unitario_snapshot: extra.preco_unitario_snapshot,
            subtotal: centsToDecimal(multiplyCents(decimalToCents(extra.preco_unitario_snapshot), extra.quantidade_por_unidade * quantity)),
          })),
        }];
      });
      if (!items.length) throw new AppError('Para cancelar todos os itens, use Cancelar pedido.', 422, 'TAB_PARTIAL_EMPTY');
      const total = centsToDecimal(addCents(...items.map(item => decimalToCents(item.subtotal))));
      const removed = centsToDecimal(multiplyCents(decimalToCents(target.preco_unitario), input.quantidade));
      if (decimalToCents(order.total) !== addCents(decimalToCents(total), decimalToCents(removed))) throw new AppError('Consumo divergente. Revise o pedido.', 409, 'TAB_TOTAL_MISMATCH');
      const original = await this.orders.updateOrder(pedidoId, order.versao, { status: 'CANCELADO', motivo_cancelamento: 'Cancelamento parcial: ' + input.motivo, cancelado_em: trx.fn.now() }, trx);
      if (!original) throw new AppError('Pedido alterado.', 409, 'ORDER_VERSION_CONFLICT');
      await this.orders.addHistory({ pedido_id: pedidoId, status_anterior: 'PENDENTE', status_novo: 'CANCELADO', usuario_id: context.user.id, origem: 'PAINEL', motivo: input.motivo }, trx);
      const replacement = await this.orders.insertOrder({
        comanda_id: id, codigo_acompanhamento: trackingCode(), canal_pedido: 'PAINEL', cliente_nome: order.cliente_nome,
        cliente_telefone: null, tipo_entrega: 'CONSUMO_LOCAL', metodo_pagamento_id: null, metodo_pagamento_nome_snapshot: null,
        fluxo_pagamento: 'TRADICIONAL', status: 'PENDENTE', status_pagamento: 'PENDENTE', subtotal: total, total,
        taxa_entrega: '0.00', desconto: '0.00', precisa_troco: false, observacoes: order.observacoes, criado_por_usuario_id: context.user.id,
        impressao_cozinha_dispensada_em: order.impressao_cozinha_dispensada_em ?? null,
      }, trx);
      await this.orders.insertItems(replacement.id, items, trx);
      await this.orders.addHistory({ pedido_id: replacement.id, status_anterior: null, status_novo: 'PENDENTE', usuario_id: context.user.id, origem: 'PAINEL', motivo: 'Saldo do pedido #' + pedidoId }, trx);
      const updated = await this.recalculate(tab, trx);
      await this.audit.record(trx, context, 'comanda', id, 'CANCELAR_ITEM', { pedido_id: pedidoId, novo_pedido_id: replacement.id, item_id: input.item_id, quantidade: input.quantidade, valor_cancelado: removed, motivo: input.motivo, total_comanda: updated.total });
      await this.release.release(trx, replacement, null);
      return { pedido_id: pedidoId, novo_pedido_id: replacement.id, total_comanda: updated.total, versao: updated.versao };
    });
    await this.outbox.flush();
    domainEvents.emit('atendimento_atualizado', { comanda_id: id });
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
