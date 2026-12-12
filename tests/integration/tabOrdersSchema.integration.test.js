import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { TabOrderService } from '../../src/services/tabOrderService.js';
import { TabPaymentService } from '../../src/services/tabPaymentService.js';
import { PrintingService } from '../../src/services/printingService.js';
import { TabRepository } from '../../src/repositories/tabRepository.js';
import { OrderRepository } from '../../src/repositories/orderRepository.js';
import { integrationEnabled as enabled, openIsolatedTestDatabase } from './isolatedDatabase.js';

let db;
beforeAll(async () => { if (enabled) db = await openIsolatedTestDatabase(); });
afterAll(async () => { await db?.destroy(); });

describe.skipIf(!enabled)('integridade do consumo local em banco isolado', () => {
  it('dispensa a impressao sem alterar o snapshot do pedido', async () => {
    const rollback = new Error('ROLLBACK_TEST_ONLY');
    await expect(db.transaction(async (trx) => {
      const user = await trx('usuarios').where({ ativo: true }).first('id');
      const [tab] = await trx('comandas').insert({
        cliente_nome: 'QA', aberto_por_usuario_id: user.id, total: '10.00',
      }).returning('id');
      const [order] = await trx('pedidos').insert({
        comanda_id: tab.id, codigo_acompanhamento: randomUUID(), canal_pedido: 'PAINEL', cliente_nome: 'QA',
        tipo_entrega: 'CONSUMO_LOCAL', subtotal: '10.00', total: '10.00', criado_por_usuario_id: user.id,
      }).returning('*');
      await trx('itens_pedido').insert({
        pedido_id: order.id, produto_nome_snapshot: 'Suco', categoria_nome_snapshot: 'Bebidas', tipo_produto_snapshot: 'BEBIDA',
        quantidade: 1, preco_base_snapshot: '10.00', preco_unitario: '10.00', subtotal: '10.00',
      });

      const service = new PrintingService(() => trx, new OrderRepository(trx));
      const context = { user, method: 'POST', endpoint: '/qa/impressao', requestId: randomUUID() };
      const tabId = String(tab.id);
      const orderId = String(order.id);
      await expect(service.chooseKitchenPrint(tabId, orderId, false, context)).resolves.toEqual({ impressao_cozinha: 'DISPENSADA' });
      await expect(service.chooseKitchenPrint(tabId, orderId, false, context)).resolves.toEqual({ impressao_cozinha: 'DISPENSADA', idempotent_replay: true });
      expect(await trx('impressoes').where({ pedido_id: order.id })).toHaveLength(0);
      const orders = await new TabRepository(trx).listOrders(tabId, { page: 1, limit: 20 });
      expect(orders.items[0]).toMatchObject({ impressao_cozinha: 'DISPENSADA', versao: order.versao, total: order.total, status: order.status });

      await expect(trx.transaction(sp => sp('pedidos').where({ id: order.id }).update({ cliente_nome: 'Alterado' })))
        .rejects.toMatchObject({ code: '23514', message: expect.stringContaining('PEDIDO_COMANDA_SNAPSHOT_IMUTAVEL') });
      await expect(trx.transaction(sp => sp('pedidos').where({ id: order.id }).update({ impressao_cozinha_dispensada_em: null })))
        .rejects.toMatchObject({ code: '23514', message: expect.stringContaining('PEDIDO_COMANDA_DISPENSA_IMUTAVEL') });
      throw rollback;
    })).rejects.toBe(rollback);
  });

  it('cancela quantidade parcial preservando snapshots e impede repeticao da versao', async () => {
    const rollback = new Error('ROLLBACK_TEST_ONLY');
    await expect(db.transaction(async trx => {
      const user = await trx('usuarios').where({ ativo: true }).first('id');
      const [tab] = await trx('comandas').insert({ cliente_nome: 'QA', aberto_por_usuario_id: user.id, total: '30.00' }).returning('*');
      const [order] = await trx('pedidos').insert({ comanda_id: tab.id, codigo_acompanhamento: randomUUID(), canal_pedido: 'PAINEL', cliente_nome: 'QA', tipo_entrega: 'CONSUMO_LOCAL', subtotal: '30.00', total: '30.00', criado_por_usuario_id: user.id }).returning('*');
      const [item] = await trx('itens_pedido').insert({ pedido_id: order.id, produto_nome_snapshot: 'Palmito', categoria_nome_snapshot: 'Pizzas', tipo_produto_snapshot: 'PIZZA', quantidade: 3, preco_base_snapshot: '10.00', preco_unitario: '10.00', subtotal: '30.00' }).returning('*');
      const service = new TabOrderService({ tabs: new TabRepository(trx), orders: new OrderRepository(trx), audit: { record: async () => {} }, release: { release: async () => {} }, outbox: { flush: async () => {} } });
      const input = { versao: tab.versao, versao_pedido: order.versao, item_id: String(item.id), quantidade: 1, motivo: 'QA parcial' };
      const result = await service.cancelItem(String(tab.id), String(order.id), input, { user });
      expect(result.total_comanda).toBe('20.00');
      expect(await trx('pedidos').where({ id: order.id }).first()).toMatchObject({ status: 'CANCELADO', total: '30.00' });
      expect(await trx('itens_pedido').where({ id: item.id }).first()).toMatchObject({ quantidade: 3, subtotal: '30.00' });
      expect(await trx('itens_pedido').where({ pedido_id: result.novo_pedido_id }).first()).toMatchObject({ quantidade: 2, subtotal: '20.00', produto_nome_snapshot: 'Palmito', categoria_nome_snapshot: 'Pizzas', tipo_produto_snapshot: 'PIZZA' });
      const kitchen = await new TabRepository(trx).kitchen({ page: 1, limit: 100 });
      expect(kitchen.items.find(row => String(row.id) === String(result.novo_pedido_id)).itens[0]).toMatchObject({ produto_nome_snapshot: 'Palmito', categoria_nome_snapshot: 'Pizzas', tipo_produto_snapshot: 'PIZZA' });
      const statement = await new TabPaymentService({ tabs: new TabRepository(trx) }).statement(String(tab.id));
      expect(statement.pedidos[0].itens[0]).toMatchObject({ produto_nome_snapshot: 'Palmito', categoria_nome_snapshot: 'Pizzas', tipo_produto_snapshot: 'PIZZA' });
      await expect(service.cancelItem(String(tab.id), String(order.id), input, { user })).rejects.toMatchObject({ code: 'TAB_VERSION_CONFLICT' });
      throw rollback;
    })).rejects.toBe(rollback);
  });
  it('aceita apenas pedidos locais vinculados a comandas abertas e isola relatorios', async () => {
    const rollback = new Error('ROLLBACK_TEST_ONLY');
    await expect(db.transaction(async (trx) => {
      const user = await trx('usuarios').where({ ativo: true }).first('id');
      const [tab] = await trx('comandas').insert({ cliente_nome: 'QA', aberto_por_usuario_id: user.id }).returning('id');
      const data = { comanda_id: tab.id, canal_pedido: 'PAINEL', cliente_nome: 'QA', tipo_entrega: 'CONSUMO_LOCAL', subtotal: '12.00', total: '12.00', criado_por_usuario_id: user.id };
      const insert = (executor, patch = {}) => executor('pedidos').insert({ ...data, codigo_acompanhamento: randomUUID().replaceAll('-', ''), ...patch }).returning('*');
      const [order] = await insert(trx);
      const [item] = await trx('itens_pedido').insert({ pedido_id: order.id, produto_nome_snapshot: 'QA', categoria_nome_snapshot: 'QA', tipo_produto_snapshot: 'LANCHE', quantidade: 1, preco_base_snapshot: '12.00', preco_unitario: '12.00', subtotal: '12.00' }).returning('id');
      await expect(trx.transaction((sp) => sp('itens_pedido').where({ id: item.id }).update({ produto_nome_snapshot: 'Alterado' }))).rejects.toMatchObject({ code: '23514' });
      await expect(trx.transaction((sp) => sp('itens_pedido').where({ id: item.id }).delete())).rejects.toMatchObject({ code: '23514' });
      expect(order.metodo_pagamento_id).toBeNull();
      expect(order.cliente_telefone).toBeNull();
      expect(await trx('vw_pedidos_vendas_elegiveis').where({ id: order.id }).first('id')).toBeUndefined();
      await expect(trx.transaction((sp) => insert(sp, { comanda_id: null }))).rejects.toMatchObject({ code: '23514' });
      await expect(trx.transaction((sp) => insert(sp, { comanda_id: null, tipo_entrega: 'RETIRADA' }))).rejects.toMatchObject({ code: '23514' });
      await expect(trx.transaction((sp) => insert(sp, { canal_pedido: 'WEB' }))).rejects.toMatchObject({ code: '23514' });
      await expect(trx.transaction((sp) => sp('pedidos').where({ id: order.id }).update({ total: '15.00', subtotal: '15.00' }))).rejects.toMatchObject({ code: '23514' });
      await expect(trx.transaction((sp) => sp('pedidos').where({ id: order.id }).update({ status_pagamento: 'PAGO' }))).rejects.toMatchObject({ code: '23514' });
      await expect(trx.transaction((sp) => sp('comandas').where({ id: tab.id }).update({ status: 'AGUARDANDO_PAGAMENTO' }))).rejects.toMatchObject({ code: '23514' });
      for (const status of ['EM_PREPARO', 'PRONTO_PARA_RETIRADA', 'ENTREGUE']) await trx('pedidos').where({ id: order.id }).update({ status });
      await trx('comandas').where({ id: tab.id }).update({ total: '12.00', status: 'AGUARDANDO_PAGAMENTO' });
      await expect(trx.transaction((sp) => insert(sp))).rejects.toMatchObject({ code: '23514' });
      throw rollback;
    })).rejects.toBe(rollback);
  });
});
