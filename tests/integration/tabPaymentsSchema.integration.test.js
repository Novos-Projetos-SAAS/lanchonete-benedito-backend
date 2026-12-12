import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { TabRepository } from '../../src/repositories/tabRepository.js';
import { TabPaymentService } from '../../src/services/tabPaymentService.js';
import { integrationEnabled as enabled, openIsolatedTestDatabase } from './isolatedDatabase.js';

let db;
beforeAll(async () => { if (enabled) db = await openIsolatedTestDatabase(); });
afterAll(async () => { await db?.destroy(); });

describe.skipIf(!enabled)('fechamento financeiro em banco isolado', () => {
  it('impede fechamento sem pagamentos, concilia e libera a mesa uma unica vez', async () => {
    const rollback = new Error('ROLLBACK_TEST_ONLY');
    await expect(db.transaction(async (trx) => {
      const user = await trx('usuarios').where({ ativo: true }).first('id');
      const pix = await trx('metodos_pagamento').where({ codigo: 'PIX' }).first();
      const cash = await trx('metodos_pagamento').where({ codigo: 'DINHEIRO' }).first();
      const [mesa] = await trx('mesas').insert({ numero: randomUUID().slice(0, 24) }).returning('id');
      const base = { mesa_id: mesa.id, aberto_por_usuario_id: user.id };
      const [tab] = await trx('comandas').insert(base).returning('id');
      const [order] = await trx('pedidos').insert({ comanda_id: tab.id, codigo_acompanhamento: randomUUID(), canal_pedido: 'PAINEL', cliente_nome: 'QA', tipo_entrega: 'CONSUMO_LOCAL', subtotal: '115.01', total: '115.01', criado_por_usuario_id: user.id }).returning('id');
      await trx('comandas').where({ id: tab.id }).update({ total: '115.01' });
      await expect(trx.transaction((sp) => sp('comandas').where({ id: tab.id }).update({ status: 'AGUARDANDO_PAGAMENTO' }))).rejects.toMatchObject({ code: '23514' });
      for (const status of ['EM_PREPARO','PRONTO_PARA_RETIRADA','ENTREGUE']) await trx('pedidos').where({ id: order.id }).update({ status });
      await trx('comandas').where({ id: tab.id }).update({ status: 'AGUARDANDO_PAGAMENTO' });
      await expect(trx.transaction((sp) => sp('comandas').insert(base))).rejects.toMatchObject({ code: '23505' });
      const close = (executor) => executor('comandas').where({ id: tab.id }).update({ status: 'PAGA', fechado_por_usuario_id: user.id, fechado_em: executor.fn.now() });
      await expect(trx.transaction(close)).rejects.toMatchObject({ code: '23514' });
      await trx('comandas_fechamentos').insert({ comanda_id: tab.id, chave: randomUUID(), payload_hash: 'a'.repeat(64), usuario_id: user.id, total: '115.01' });
      await expect(trx.transaction((sp) => sp.raw('SET CONSTRAINTS comanda_fechamento_commit_guard IMMEDIATE'))).rejects.toMatchObject({ code: '23514' });
      await trx('comandas_pagamentos').insert({ comanda_id: tab.id, metodo_pagamento_id: pix.id, metodo_codigo_snapshot: pix.codigo, metodo_nome_snapshot: pix.nome, valor: '50.01', valor_entregue: '50.01', troco: '0.00' });
      await expect(trx.transaction(close)).rejects.toMatchObject({ code: '23514' });
      await trx('comandas_pagamentos').insert({ comanda_id: tab.id, metodo_pagamento_id: cash.id, metodo_codigo_snapshot: cash.codigo, metodo_nome_snapshot: cash.nome, valor: '65.00', valor_entregue: '70.00', troco: '5.00' });
      await close(trx);
      const payments = await trx('comandas_pagamentos').where({ comanda_id: tab.id }).select('id');
      const movements = await trx('caixa_movimentos').whereIn('comanda_pagamento_id', payments.map((p) => p.id)).orderBy('id');
      expect(movements).toHaveLength(2);
      expect(movements.map((m) => m.valor)).toEqual(['50.01','65.00']);
      expect(movements.every((m) => m.origem === 'COMANDA' && m.pedido_id === null)).toBe(true);
      await trx.raw('SET CONSTRAINTS comanda_fechamento_commit_guard IMMEDIATE');
      await expect(trx.transaction((sp) => sp('comandas_pagamentos').where({ comanda_id: tab.id }).delete())).rejects.toMatchObject({ code: '23514' });
      await expect(trx.transaction((sp) => sp('comandas').where({ id: tab.id }).update({ status: 'ABERTA', fechado_em: null, fechado_por_usuario_id: null }))).rejects.toMatchObject({ code: '23514' });
      await trx('comandas').insert(base);
      const [cashShift] = await trx('caixas').insert({ chave: randomUUID(), saldo_inicial: '100.00', aberto_por: user.id }).returning('id');
      const service = new TabPaymentService({ tabs: new TabRepository(trx), audit: { record: async () => {} } });
      const current = await trx('comandas').where({ id: tab.id }).first();
      const input = { chave: randomUUID(), versao: current.versao, motivo: 'QA estorno', devolucao_confirmada: true };
      const receipt = await service.refund(String(tab.id), input, { user });
      expect(receipt.estorno).toMatchObject({ total: '115.01', caixa_id: cashShift.id });
      expect((await service.refund(String(tab.id), input, { user })).estorno).toEqual(receipt.estorno);
      await expect(service.refund(String(tab.id), { ...input, chave: randomUUID() }, { user })).rejects.toMatchObject({ code: 'TAB_ALREADY_REFUNDED' });
      const refunds = await trx('caixa_movimentos').where({ caixa_id: cashShift.id, tipo: 'ESTORNO' }).orderBy('id');
      expect(refunds.map(row => row.valor)).toEqual(['50.01', '65.00']);
      expect(await trx('comandas').where({ id: tab.id }).first()).toMatchObject({ status: 'PAGA', total: '115.01' });
      await expect(trx.transaction(sp => sp('comandas_estornos').where({ comanda_id: tab.id }).delete())).rejects.toMatchObject({ code: '23514' });
      throw rollback;
    })).rejects.toBe(rollback);
  });
});
