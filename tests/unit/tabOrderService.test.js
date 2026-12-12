import { describe, expect, it, vi } from 'vitest';
import { TabOrderService } from '../../src/services/tabOrderService.js';
import { priceItems, priceOrder, pricingProductIds } from '../../src/services/orderPricingService.js';
import { receiptLines } from '../../src/printing/receiptFormatter.js';
import { createOrderSchema } from '../../src/validators/schemas.js';
import { tabOrderSchema } from '../../src/validators/tabSchemas.js';

const product = { id: '1', nome: 'Lanche QA', tipo: 'LANCHE', categoria_nome: 'Lanches', preco_base: '18.00', ativo: true, disponivel_hoje: true, categoria_ativa: true };
const bread = { id: '2', produto_id: '1', nome: 'Brioche', acrescimo: '1.50', ativo: true, vinculo_ativo: true };
const extra = { id: '3', produto_id: '1', nome: 'Adicional QA', preco: '2.25', ativo: true, vinculo_ativo: true, disponivel_hoje: true, max_quantidade_por_item: 3 };
const catalogData = { products: [product], breads: [bread], additionals: [extra], paymentMethod: null };
const item = { produto_id: '1', tipo_pao_id: '2', quantidade: 2, adicionais: [{ adicional_id: '3', quantidade: 2 }] };
const input = { chave: 'd362fae7-65e4-4dd0-8423-afd74c6289b0', versao: 1, itens: [item] };
const context = { user: { id: '9' } };
const tab = { id: '10', status: 'ABERTA', versao: 1, cliente_nome: null };
const order = { id: '20', comanda_id: '10', status: 'PENDENTE', status_pagamento: 'PENDENTE', versao: 1 };
function fixture() {
  const printJobs = vi.fn().mockResolvedValue([]);
  const trx = vi.fn(() => ({ where: () => ({ select: () => ({ forUpdate: printJobs }) }) }));
  trx.fn = { now: () => new Date() };
  const tabs = {
    database: { transaction: (fn) => fn(trx) },
    tab: vi.fn().mockResolvedValue(tab),
    totalFromOrders: vi.fn().mockResolvedValue('48.00'),
    updateTab: vi.fn(async (_, patch) => ({ ...patch, versao: 2 })),
  };
  const orders = {
    insertOrder: vi.fn().mockResolvedValue(order), insertItems: vi.fn(), addHistory: vi.fn(),
    detail: vi.fn().mockResolvedValue(order), updateOrder: vi.fn().mockResolvedValue({ ...order, status: 'CANCELADO' }),
  };
  const catalog = { catalogForPricing: vi.fn().mockResolvedValue(catalogData) };
  const audit = { record: vi.fn() };
  const once = vi.fn(async (_trx, _identity, _payload, callback) => callback());
  const release = { release: vi.fn() }; const outbox = { flush: vi.fn() }; const enqueue = vi.fn();
  return { service: new TabOrderService({ tabs, orders, catalog, audit, once, release, outbox, enqueue }), trx, tabs, orders, catalog, audit, once, release, outbox, enqueue, printJobs };
}

describe('pedidos de consumo local', () => {
  it('lanca uma pizza meio a meio com preco proporcional e os dois sabores no comprovante', async () => {
    const { service, orders, catalog, trx } = fixture();
    const first = { ...product, id: '10', nome: 'Frango com Catupiry', tipo: 'PIZZA', categoria_id: '2', categoria_nome: 'Pizzas', preco_base: '79.99' };
    const second = { ...first, id: '11', nome: 'Moda da Casa', preco_base: '95.99' };
    const pizza = { produto_id: first.id, segundo_sabor_id: second.id, quantidade: 1, adicionais: [] };
    catalog.catalogForPricing.mockResolvedValue({ ...catalogData, products: [first, second] });
    await service.create(tab.id, tabOrderSchema.parse({ ...input, itens: [pizza] }), context);
    expect(catalog.catalogForPricing).toHaveBeenCalledWith([first.id, second.id], null, trx);
    const saved = orders.insertItems.mock.calls[0][1];
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ produto_id: '10', segundo_sabor_id: '11', segundo_sabor_nome_snapshot: 'Moda da Casa', quantidade: 1, subtotal: '87.99' });
    const ticket = receiptLines({ ...order, itens: saved }, { columns: 64 }).join(' ');
    expect(ticket).toContain('Meia Frango com Catupiry + meia Moda da Casa');
  });

  it('mantem a pizza inteira e rejeita combinacoes invalidas ou indisponiveis', () => {
    const first = { ...product, id: '10', tipo: 'PIZZA', categoria_id: '2', preco_base: '79.99' };
    const second = { ...first, id: '11', preco_base: '80.00' };
    const pizza = { produto_id: '10', quantidade: 2, adicionais: [] };
    const catalog = { ...catalogData, products: [first, second] };
    expect(priceItems([pizza], catalog).subtotalCents).toBe(15998);
    expect(priceItems([{ ...pizza, segundo_sabor_id: '11' }], catalog).subtotalCents).toBe(16000);
    expect(pricingProductIds([{ ...pizza, segundo_sabor_id: '11' }, pizza])).toEqual(['10', '11']);
    expect(() => priceItems([{ ...pizza, segundo_sabor_id: '10' }], catalog)).toThrow(expect.objectContaining({ code: 'INVALID_PIZZA_FLAVOR' }));
    for (const patch of [{ tipo: 'LANCHE' }, { categoria_id: '3' }, { disponivel_hoje: false }]) {
      expect(() => priceItems([{ ...pizza, segundo_sabor_id: '11' }], { ...catalog, products: [first, { ...second, ...patch }] }))
        .toThrow(expect.objectContaining({ code: 'INVALID_PIZZA_FLAVOR' }));
    }
  });
  it('compartilha precificacao, preserva snapshots e calcula adicionais por unidade', () => {
    const priced = priceItems([item], catalogData);
    expect(priced.subtotalCents).toBe(4800);
    expect(priced.items[0]).toMatchObject({ preco_unitario: '24.00', subtotal: '48.00', tipo_pao_nome_snapshot: 'Brioche', adicionais: [{ subtotal: '9.00' }] });
    expect(priceOrder({ tipo_entrega: 'RETIRADA', itens: [item] }, { ...catalogData, paymentMethod: { codigo: 'PIX' } }, {}).total).toBe('48.00');
    expect(() => priceOrder({ tipo_entrega: 'RETIRADA', itens: [item] }, catalogData, {})).toThrow(expect.objectContaining({ code: 'PAYMENT_METHOD_UNAVAILABLE' }));
    expect(() => priceItems([item], { ...catalogData, products: [{ ...product, disponivel_hoje: false }] })).toThrow(expect.objectContaining({ code: 'PRODUCT_UNAVAILABLE' }));
  });
  it('nao aceita consumo local na criacao convencional nem aceita preco enviado pelo cliente', () => {
    expect(tabOrderSchema.safeParse(input).success).toBe(true);
    expect(tabOrderSchema.safeParse({ ...input, total: '1.00' }).success).toBe(false);
    expect(createOrderSchema.safeParse({ cliente: { nome: 'QA', telefone: '11999999999' }, tipo_entrega: 'CONSUMO_LOCAL', metodo_pagamento_id: '1', itens: [item] }).success).toBe(false);
  });
  it('lanca sem telefone ou pagamento e atualiza total sob lock', async () => {
    const { service, tabs, orders, trx, catalog, audit, once, release, outbox } = fixture();
    await expect(service.create('10', input, context)).resolves.toMatchObject({ pedido_id: '20', total_pedido: '48.00', total_comanda: '48.00', versao: 2 });
    expect(tabs.tab).toHaveBeenCalledWith('10', trx, true);
    expect(catalog.catalogForPricing).toHaveBeenCalledWith(['1'], null, trx);
    expect(orders.insertOrder).toHaveBeenCalledWith(expect.objectContaining({ tipo_entrega: 'CONSUMO_LOCAL', cliente_telefone: null, metodo_pagamento_id: null, comanda_id: '10', status_pagamento: 'PENDENTE' }), trx);
    expect(orders.insertItems).toHaveBeenCalledWith('20', expect.arrayContaining([expect.objectContaining({ subtotal: '48.00' })]), trx);
    expect(tabs.updateTab).toHaveBeenCalledWith(tab, { total: '48.00' }, trx);
    expect(audit.record).toHaveBeenCalledOnce();
    expect(release.release).toHaveBeenCalledWith(trx, order, null);
    expect(outbox.flush).toHaveBeenCalledOnce();
    expect(once.mock.calls[0][1].chave).toMatch(/^comandas\/pedidos\/9\/10\//);
  });
  it('retorna replay antes de validar versao e nao cria novo pedido', async () => {
    const { service, once, tabs, orders } = fixture();
    once.mockResolvedValue({ pedido_id: '20', idempotent_replay: true });
    await expect(service.create('10', input, context)).resolves.toMatchObject({ idempotent_replay: true });
    expect(tabs.tab).not.toHaveBeenCalled();
    expect(orders.insertOrder).not.toHaveBeenCalled();
  });
  it('bloqueia comanda fechada ou versao antiga', async () => {
    const { service, tabs, orders } = fixture();
    tabs.tab.mockResolvedValue({ ...tab, status: 'PAGA' });
    await expect(service.create('10', input, context)).rejects.toMatchObject({ code: 'TAB_NOT_OPEN' });
    tabs.tab.mockResolvedValue({ ...tab, versao: 2 });
    await expect(service.create('10', input, context)).rejects.toMatchObject({ code: 'TAB_VERSION_CONFLICT' });
    expect(orders.insertOrder).not.toHaveBeenCalled();
  });
  it('cancela pedido pendente e recalcula sem apagar o historico', async () => {
    const { service, tabs, orders, trx } = fixture();
    tabs.totalFromOrders.mockResolvedValue('0.00');
    await expect(service.cancel('10', '20', { versao: 1, versao_pedido: 1, motivo: 'Desistencia' }, context)).resolves.toMatchObject({ status: 'CANCELADO', total_comanda: '0.00' });
    expect(orders.updateOrder).toHaveBeenCalledWith('20', 1, expect.objectContaining({ status: 'CANCELADO' }), trx);
    expect(orders.addHistory).toHaveBeenCalledOnce();
  });
  it('nao cancela pedido pertencente a outra comanda', async () => {
    const { service, orders } = fixture();
    orders.detail.mockResolvedValue({ ...order, comanda_id: '11' });
    await expect(service.cancel('10', '20', { versao: 1, versao_pedido: 1, motivo: 'Desistencia' }, context)).rejects.toMatchObject({ code: 'TAB_ORDER_NOT_FOUND' });
    expect(orders.updateOrder).not.toHaveBeenCalled();
  });
});

describe('controle da producao e cancelamento operacional', () => {
  it('avanca producao e registra evento dentro da transacao', async () => {
    const { service, orders, trx, enqueue, outbox } = fixture();
    orders.updateOrder.mockResolvedValue({ ...order, status: 'EM_PREPARO', versao: 2 });
    await expect(service.changeStatus('10', '20', { versao: 1, versao_pedido: 1, status: 'EM_PREPARO' }, context)).resolves.toMatchObject({ status: 'EM_PREPARO', versao_pedido: 2 });
    expect(enqueue).toHaveBeenCalledWith(trx, '20', 'atendimento_atualizado', 'pedido:20:producao:2', { comanda_id: '10' });
    expect(outbox.flush).toHaveBeenCalledOnce();
  });
  it('bloqueia cancelamento com impressao ativa mesmo com cozinha ciente', async () => {
    const { service, orders, printJobs } = fixture();
    printJobs.mockResolvedValue([{ id: '30', status: 'EM_PROCESSAMENTO' }]);
    await expect(service.cancel('10', '20', { versao: 1, versao_pedido: 1, motivo: 'QA', cozinha_ciente: true }, context)).rejects.toMatchObject({ code: 'TAB_ORDER_PRINT_PENDING' });
    expect(orders.updateOrder).not.toHaveBeenCalled();
  });
  it('exige confirmacao quando ja houve impressao', async () => {
    const { service, orders, printJobs, tabs } = fixture();
    printJobs.mockResolvedValue([{ id: '30', status: 'CONCLUIDA' }]);
    const input = { versao: 1, versao_pedido: 1, motivo: 'QA' };
    await expect(service.cancel('10', '20', input, context)).rejects.toMatchObject({ code: 'TAB_ORDER_KITCHEN_ACK_REQUIRED' });
    expect(orders.updateOrder).not.toHaveBeenCalled();
    tabs.totalFromOrders.mockResolvedValue('0.00');
    await expect(service.cancel('10', '20', { ...input, cozinha_ciente: true }, context)).resolves.toMatchObject({ status: 'CANCELADO', total_comanda: '0.00' });
  });
});
