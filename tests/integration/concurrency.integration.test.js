import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { integrationEnabled, openIsolatedTestDatabase } from './isolatedDatabase.js';
import { CashRepository } from '../../src/repositories/cashRepository.js';
import { TabRepository } from '../../src/repositories/tabRepository.js';
import { OrderRepository } from '../../src/repositories/orderRepository.js';
import { CashService } from '../../src/services/cashService.js';
import { TabService } from '../../src/services/tabService.js';
import { TabPaymentService } from '../../src/services/tabPaymentService.js';
import { TabOrderService } from '../../src/services/tabOrderService.js';
import { PrintingService } from '../../src/services/printingService.js';

// Esta suite faz commits reais e não pode rodar em banco de homologacao persistente.
const enabled = integrationEnabled && process.env.GITHUB_ACTIONS === 'true' && process.env.BENEDITO_CI_CONCURRENCY === 'true';
let db;
beforeAll(async () => {
  if (!enabled) return;
  db = await openIsolatedTestDatabase();
  const { rows: [identity] } = await db.raw("SELECT current_database() AS db, current_setting('neon.project_id',true) AS neon");
  expect(identity.db).toBe('benedito_test_ci');
  expect(identity.neon).toBeNull();
});
afterAll(async () => { await db?.destroy(); });

function winner(results) {
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  return results.find(result => result.status === 'fulfilled').value;
}

describe.skipIf(!enabled)('concorrencia real - caixa e comandas', () => {
  it('grava uma única impressão quando dois operadores escolhem ao mesmo tempo', async () => {
    const user = await db('usuarios').where({ ativo: true }).first();
    const [second] = await db('usuarios').insert({
      nivel_acesso_id: user.nivel_acesso_id, nome: 'Operador impressão QA', email: randomUUID() + '@example.invalid',
      senha_hash: 'fixture-inativa', ativo: true,
    }).returning('id');
    const contexts = [user, second].map(operator => ({ user: operator, method: 'POST', endpoint: '/qa/print', requestId: randomUUID() }));
    const printing = new PrintingService(() => db, new OrderRepository(db));
    const config = await db('configuracoes_loja').where({ id: 1 }).first('metodo_impressao');
    await db('configuracoes_loja').where({ id: 1 }).update({ metodo_impressao: 'ANDROID_BLUETOOTH' });
    const createOrder = () => db.transaction(async (trx) => {
      const [tab] = await trx('comandas').insert({ cliente_nome: 'QA Impressão', aberto_por_usuario_id: user.id, total: '10.00' }).returning('id');
      const [order] = await trx('pedidos').insert({
        comanda_id: tab.id, codigo_acompanhamento: randomUUID(), canal_pedido: 'PAINEL', cliente_nome: 'QA',
        tipo_entrega: 'CONSUMO_LOCAL', subtotal: '10.00', total: '10.00', criado_por_usuario_id: user.id,
      }).returning('id');
      await trx('itens_pedido').insert({
        pedido_id: order.id, produto_nome_snapshot: 'QA', categoria_nome_snapshot: 'QA', tipo_produto_snapshot: 'BEBIDA',
        quantidade: 1, preco_base_snapshot: '10.00', preco_unitario: '10.00', subtotal: '10.00',
      });
      return { tabId: String(tab.id), orderId: String(order.id) };
    });
    try {
      const { tabId, orderId } = await createOrder();
      const requests = await Promise.all(contexts.map(context => printing.chooseKitchenPrint(tabId, orderId, true, context)));
      expect(requests.filter(({ idempotent_replay }) => idempotent_replay)).toHaveLength(1);
      expect(await db('impressoes').where({ pedido_id: orderId })).toHaveLength(1);
      await db('impressoes').where({ pedido_id: orderId }).update({ status: 'CONCLUIDA', resultado: 'ENVIADO' });
      const orders = await new TabRepository(db).listOrders(tabId, { page: 1, limit: 20 });
      expect(orders.items[0].impressao_cozinha).toBe('IMPRESSO');

      const race = await createOrder();
      const results = await Promise.allSettled(contexts.map((context, index) => printing.chooseKitchenPrint(race.tabId, race.orderId, index === 0, context)));
      const choice = winner(results);
      expect(results.find(result => result.status === 'rejected').reason.code).toBe('KITCHEN_PRINT_ALREADY_DECIDED');
      expect(await db('impressoes').where({ pedido_id: race.orderId })).toHaveLength(choice.impressao_cozinha === 'NA_FILA' ? 1 : 0);
    } finally {
      await db('configuracoes_loja').where({ id: 1 }).update(config);
    }
  });

  it('serializa abertura, sangria, cancelamento parcial, pagamento e estorno concorrentes', async () => {
    const user = await db('usuarios').where({ ativo: true }).first();
    const [second] = await db('usuarios').insert({ nivel_acesso_id: user.nivel_acesso_id, nome: 'Segundo operador QA', email: randomUUID() + '@example.invalid', senha_hash: 'fixture-inativa', ativo: true }).returning('id');
    const contexts = [user, second].map(u => ({ user: u, method: 'POST', endpoint: '/qa/concurrency', requestId: randomUUID() }));
    const cash = new CashService({ repo: new CashRepository(db) });
    const tabs = new TabRepository(db);
    const audit = new TabService({ repository: tabs });
    const payment = new TabPaymentService({ tabs, audit });
    const orderService = new TabOrderService({ tabs, orders: new OrderRepository(db), audit, release: { release: async () => {} }, outbox: { flush: async () => {} } });
    const open = winner(await Promise.allSettled(contexts.map(context => cash.open({ chave: randomUUID(), saldo_inicial: '100.00' }, context))));
    const id = String(open.caixa.id);
    const moved = winner(await Promise.allSettled(Array.from({ length: 4 }, (_, i) => cash.move(id, { chave: randomUUID(), versao: open.caixa.versao, revisao_movimentos: open.revisao_movimentos, tipo: 'SANGRIA', valor: '10.00', motivo: 'QA concorrente' }, contexts[i % 2]))));
    expect(moved.resumo.dinheiro_esperado).toBe('90.00');
    expect(await db('caixa_movimentos').where({ caixa_id: id, tipo: 'SANGRIA' })).toHaveLength(1);
    const [tab] = await db('comandas').insert({ cliente_nome: 'QA concorrencia', aberto_por_usuario_id: user.id, total: '30.00' }).returning('*');
    const tabId = String(tab.id);
    const [order] = await db.transaction(async trx => {
      const rows = await trx('pedidos').insert({ comanda_id: tab.id, codigo_acompanhamento: randomUUID(), canal_pedido: 'PAINEL', cliente_nome: 'QA', tipo_entrega: 'CONSUMO_LOCAL', subtotal: '30.00', total: '30.00', criado_por_usuario_id: user.id }).returning('*');
      const [item] = await trx('itens_pedido').insert({ pedido_id: rows[0].id, produto_nome_snapshot: 'QA', categoria_nome_snapshot: 'QA', tipo_produto_snapshot: 'LANCHE', quantidade: 3, preco_base_snapshot: '10.00', preco_unitario: '10.00', subtotal: '30.00' }).returning('id');
      return [{ ...rows[0], itemId: item.id }];
    });
    const partial = winner(await Promise.allSettled(contexts.map(context => orderService.cancelItem(tabId, String(order.id), { versao: tab.versao, versao_pedido: order.versao, item_id: String(order.itemId), quantidade: 1, motivo: 'QA' }, context))));
    expect(partial.total_comanda).toBe('20.00');
    expect(await db('pedidos').where({ comanda_id: tab.id }).whereNot('status', 'CANCELADO')).toHaveLength(1);
    const next = String(partial.novo_pedido_id);
    for (const status of ['EM_PREPARO','PRONTO_PARA_RETIRADA','ENTREGUE']) await db('pedidos').where({ id: next }).update({ status });
    const bill = await payment.request(tabId, { versao: partial.versao }, contexts[0]);
    const pix = await db('metodos_pagamento').where({ codigo: 'PIX' }).first('id');
    const cashMethod = await db('metodos_pagamento').where({ codigo: 'DINHEIRO' }).first('id');
    const paid = winner(await Promise.allSettled(contexts.map(context => payment.close(tabId, { chave: randomUUID(), versao: bill.versao, pagamentos: [{ metodo_pagamento_id: cashMethod.id, valor: '10.00' }, { metodo_pagamento_id: pix.id, valor: '10.00' }] }, context))));
    expect(paid.total).toBe('20.00');
    expect(await db('comandas_pagamentos').where({ comanda_id: tab.id })).toHaveLength(2);
    expect((await cash.current()).resumo.dinheiro_esperado).toBe('100.00');
    const current = await tabs.tab(tabId);
    winner(await Promise.allSettled(contexts.map(context => payment.refund(tabId, { chave: randomUUID(), versao: current.versao, motivo: 'QA', devolucao_confirmada: true }, context))));
    expect(await db('comandas_estornos').where({ comanda_id: tab.id })).toHaveLength(1);
    const summary = await cash.current();
    expect(summary.resumo).toMatchObject({ recebimentos: '20.00', estornos: '20.00', liquido: '0.00', dinheiro_esperado: '90.00' });
    expect(await db('caixa_movimentos').where({ caixa_id: id, tipo: 'ESTORNO' })).toHaveLength(2);
    const closed = winner(await Promise.allSettled(contexts.map(context => cash.close(id, { versao: summary.caixa.versao, revisao_movimentos: summary.revisao_movimentos, dinheiro_esperado: '90.00', dinheiro_contado: '85.00', motivo_diferenca: 'QA falta conferida' }, context))));
    expect(closed.caixa).toMatchObject({ status: 'FECHADO', diferenca: '-5.00' });
    expect(await cash.current()).toBeNull();
  });
});
