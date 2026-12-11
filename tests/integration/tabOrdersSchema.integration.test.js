import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { integrationEnabled as enabled, openIsolatedTestDatabase } from './isolatedDatabase.js';

let db;
beforeAll(async () => { if (enabled) db = await openIsolatedTestDatabase(); });
afterAll(async () => { await db?.destroy(); });

describe.skipIf(!enabled)('integridade do consumo local em banco isolado', () => {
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
