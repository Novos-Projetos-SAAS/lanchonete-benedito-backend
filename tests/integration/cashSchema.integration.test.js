import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { CashRepository } from '../../src/repositories/cashRepository.js';
import { CashService } from '../../src/services/cashService.js';
import { integrationEnabled as enabled, openIsolatedTestDatabase } from './isolatedDatabase.js';

let db;
beforeAll(async () => { if (enabled) db = await openIsolatedTestDatabase(); });
afterAll(async () => { await db?.destroy(); });

describe.skipIf(!enabled)('caixa em banco de teste isolado', () => {
  it('discrimina produtos, taxa e desconto de delivery sem alterar o recebimento', async () => {
    const rollback = new Error('ROLLBACK_TEST_ONLY');
    await expect(db.transaction(async (trx) => {
      const user = await trx('usuarios').where({ ativo: true }).first('id');
      const method = await trx('metodos_pagamento').where({ codigo: 'PIX' }).first();
      const [shift] = await trx('caixas').insert({ chave: randomUUID(), saldo_inicial: '100.00', aberto_por: user.id }).returning('id');
      const [order] = await trx('pedidos').insert({
        codigo_acompanhamento: randomUUID(), canal_pedido: 'PAINEL', cliente_nome: 'QA', cliente_telefone: '11999999999',
        tipo_entrega: 'ENTREGA', endereco_logradouro: 'Rua QA', endereco_numero: '1', endereco_bairro: 'QA', endereco_cidade: 'QA', endereco_uf: 'SP',
        metodo_pagamento_id: method.id, metodo_pagamento_nome_snapshot: method.nome, subtotal: '20.00', taxa_entrega: '2.00', desconto: '1.00', total: '21.00',
        criado_por_usuario_id: user.id,
      }).returning('id');
      await trx('pedidos').where({ id: order.id }).update({ status_pagamento: 'PAGO' });
      const repo = new CashRepository(trx);
      const result = await repo.movements(shift.id, { page: 1, limit: 20 });
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ tipo: 'RECEBIMENTO', origem: 'ENTREGA', metodo: 'PIX', valor: '21.00', pedido_subtotal: '20.00', pedido_taxa_entrega: '2.00', pedido_desconto: '1.00' });
      const service = new CashService({ repo });
      expect((await service.summary(shift.id, trx)).resumo).toMatchObject({ dinheiro_esperado: '100.00', recebimentos: '21.00' });
      expect(await repo.detailedReport(null, trx, shift.id)).toEqual([expect.objectContaining({ tipo: 'RECEBIMENTO', valor: '21.00', produtos: '20.00', taxa_entrega: '2.00', descontos: '1.00', sem_composicao: '0.00' })]);
      throw rollback;
    })).rejects.toBe(rollback);
  });
  it('bloqueia quatro sangrias com chaves diferentes na mesma revisao e aceita repeticao idempotente', async () => {
    const rollback = new Error('ROLLBACK_TEST_ONLY');
    await expect(db.transaction(async (trx) => {
      const user = await trx('usuarios').where({ ativo: true }).first('id');
      const service = new CashService({ repo: new CashRepository(trx), audit: { registrar: async () => {} } });
      const context = { user, method: 'POST', endpoint: '/qa', requestId: randomUUID() };
      const initial = await service.open({ chave: randomUUID(), saldo_inicial: '235.00' }, context);
      const id = String(initial.caixa.id);
      const move = { chave: randomUUID(), versao: initial.caixa.versao, revisao_movimentos: initial.revisao_movimentos, tipo: 'SANGRIA', valor: '50.00', motivo: 'QA' };
      expect(initial.revisao_movimentos).toBe(0);
      const first = await service.move(id, move, context);
      expect(first.resumo.dinheiro_esperado).toBe('185.00');
      expect(first.revisao_movimentos).toBe(1);
      for (let i = 0; i < 3; i += 1) {
        await expect(service.move(id, { ...move, chave: randomUUID() }, context)).rejects.toMatchObject({ code: 'CASH_CONFLICT' });
      }
      expect((await service.move(id, move, context)).resumo.dinheiro_esperado).toBe('185.00');
      expect(await trx('caixa_movimentos').where({ caixa_id: id, tipo: 'SANGRIA' })).toHaveLength(1);
      const supply = await service.move(id, { ...move, chave: randomUUID(), revisao_movimentos: 1, tipo: 'SUPRIMENTO', valor: '30.00' }, context);
      expect(supply.resumo.dinheiro_esperado).toBe('215.00');
      // Mesmo saldo informado nao autoriza fechar a partir de uma revisao antiga.
      const close = { versao: initial.caixa.versao, revisao_movimentos: 1, dinheiro_esperado: '215.00', dinheiro_contado: '215.00' };
      await expect(service.close(id, close, context)).rejects.toMatchObject({ code: 'CASH_CONFLICT' });
      expect((await service.close(id, { ...close, revisao_movimentos: 2 }, context)).caixa.status).toBe('FECHADO');
      throw rollback;
    })).rejects.toBe(rollback);
  });
  it('captura recebimento e estorno uma vez, fecha com saldo conferido e preserva movimentos', async () => {
    const rollback = new Error('ROLLBACK_TEST_ONLY');
    await expect(db.transaction(async (trx) => {
      const user = await trx('usuarios').where({ ativo: true }).first('id', 'nome');
      const method = await trx('metodos_pagamento').where({ codigo: 'DINHEIRO' }).first();
      expect(await trx('caixas').where({ status: 'ABERTO' }).first()).toBeUndefined();
      const open = (executor) => executor('caixas').insert({ chave: randomUUID(), aberto_por: user.id, saldo_inicial: '100.00' }).returning('*');
      const [shift] = await open(trx);
      const repo = new CashRepository(trx);
      expect(await repo.shift(shift.id)).toMatchObject({ aberto_por_nome: user.nome, fechado_por_nome: null });
      expect((await repo.shifts({ page: 1, limit: 20, status: 'ABERTO' })).items[0]).toMatchObject({ id: shift.id, aberto_por_nome: user.nome });
      await expect(trx.transaction(open)).rejects.toMatchObject({ code: '23505' });
      const createOrder = async () => (await trx('pedidos').insert({
        codigo_acompanhamento: randomUUID(), canal_pedido: 'PAINEL', cliente_nome: 'QA', cliente_telefone: '11999999999',
        tipo_entrega: 'RETIRADA', metodo_pagamento_id: method.id, metodo_pagamento_nome_snapshot: method.nome,
        subtotal: '35.50', total: '35.50', criado_por_usuario_id: user.id,
      }).returning('id'))[0];
      const order = await createOrder();
      await trx.raw("SELECT set_config('benedito.caixa_operador_id', ?, true)", [String(user.id)]);
      await trx('pedidos').where({ id: order.id }).update({ status_pagamento: 'PAGO' });
      await trx('pedidos').where({ id: order.id }).update({ status_pagamento: 'PAGO' });
      expect(await trx('caixa_movimentos').where({ pedido_id: order.id })).toHaveLength(1);
      expect(await trx('caixa_movimentos').where({ pedido_id: order.id }).first()).toMatchObject({ usuario_id: user.id });
      await trx.raw("SELECT set_config('benedito.caixa_motivo', ?, true)", ['Estorno QA']);
      await trx('pedidos').where({ id: order.id }).update({ status_pagamento: 'ESTORNADO' });
      expect(await trx('caixa_movimentos').where({ pedido_id: order.id })).toHaveLength(2);
      expect(await trx('caixa_movimentos').where({ pedido_id: order.id, tipo: 'ESTORNO' }).first()).toMatchObject({ usuario_id: user.id, motivo: 'Estorno QA' });
      await trx.raw("SELECT set_config('benedito.caixa_operador_id', '', true), set_config('benedito.caixa_motivo', '', true)");
      const manual = (executor, tipo, valor) => executor('caixa_movimentos').insert({
        caixa_id: shift.id, chave: 'manual:' + randomUUID(), tipo, origem: 'CAIXA', metodo: 'DINHEIRO', usuario_id: user.id, motivo: 'QA', valor,
      });
      await manual(trx, 'SUPRIMENTO', '20.00');
      await manual(trx, 'SANGRIA', '10.00');
      const close = (executor, expected) => executor('caixas').where({ id: shift.id }).update({
        status: 'FECHADO', versao: 2, fechado_por: user.id, fechado_em: executor.fn.now(),
        dinheiro_esperado: expected, dinheiro_contado: '110.00', diferenca: expected === '110.00' ? '0.00' : '1.00', motivo_diferenca: 'QA',
      });
      await expect(trx.transaction((sp) => close(sp, '109.00'))).rejects.toMatchObject({ code: '23514' });
      await close(trx, '110.00');
      expect((await repo.summary(shift.id, trx)).caixa).toMatchObject({ aberto_por_nome: user.nome, fechado_por_nome: user.nome });
      const movements = await repo.movements(shift.id, { page: 1, limit: 20 });
      expect(movements.items.length).toBeGreaterThan(0);
      expect(movements.items.every((row) => row.usuario_nome === user.nome)).toBe(true);
      expect(movements.items.find(row => row.tipo === 'RECEBIMENTO')).toMatchObject({ pedido_subtotal: '35.50', pedido_taxa_entrega: '0.00', pedido_desconto: '0.00' });
      expect(movements.items.find(row => row.tipo === 'SANGRIA')).toMatchObject({ pedido_subtotal: null, pedido_taxa_entrega: null, pedido_desconto: null });
      await expect(trx.transaction((sp) => manual(sp, 'SUPRIMENTO', '1.00'))).rejects.toMatchObject({ code: '23514' });
      await expect(trx.transaction((sp) => sp('caixa_movimentos').where({ caixa_id: shift.id }).delete())).rejects.toMatchObject({ code: '23514' });
      const outside = await createOrder();
      await trx('pedidos').where({ id: outside.id }).update({ status_pagamento: 'PAGO' });
      expect(await trx('caixa_movimentos').where({ pedido_id: outside.id }).first()).toMatchObject({ caixa_id: null, valor: '35.50' });
      const { rows: [day] } = await trx.raw("SELECT (criado_em AT TIME ZONE 'America/Sao_Paulo')::date::text AS dia FROM caixa_movimentos WHERE pedido_id = ? ORDER BY id LIMIT 1", [order.id]);
      const report = await repo.report({ data_inicio: day.dia, data_fim: day.dia });
      expect(report).toEqual(expect.arrayContaining([
        { dia: day.dia, tipo: 'RECEBIMENTO', origem: 'RETIRADA', metodo: 'DINHEIRO', vinculado: true, valor: '35.50', quantidade: '1' },
        { dia: day.dia, tipo: 'RECEBIMENTO', origem: 'RETIRADA', metodo: 'DINHEIRO', vinculado: false, valor: '35.50', quantidade: '1' },
        { dia: day.dia, tipo: 'ESTORNO', origem: 'RETIRADA', metodo: 'DINHEIRO', vinculado: true, valor: '35.50', quantidade: '1' },
        { dia: day.dia, tipo: 'SANGRIA', origem: 'CAIXA', metodo: 'DINHEIRO', vinculado: true, valor: '10.00', quantidade: '1' },
        { dia: day.dia, tipo: 'SUPRIMENTO', origem: 'CAIXA', metodo: 'DINHEIRO', vinculado: true, valor: '20.00', quantidade: '1' },
      ]));
      expect(await repo.report({ data_inicio: '2000-01-01', data_fim: '2000-01-02' })).toEqual([]);
      const detailed = await repo.detailedReport({ data_inicio: day.dia, data_fim: day.dia }, trx);
      expect(detailed).toEqual(expect.arrayContaining([expect.objectContaining({ tipo: 'RECEBIMENTO', vinculado: true, usuario_nome: user.nome, produtos: '35.50', taxa_entrega: '0.00' }), expect.objectContaining({ tipo: 'RECEBIMENTO', vinculado: false, usuario_id: null, produtos: '35.50' })]));
      expect(await repo.closedForPeriod({ data_inicio: day.dia, data_fim: day.dia }, trx)).toEqual([expect.objectContaining({ id: shift.id, dinheiro_contado: '110.00' })]);
      throw rollback;
    })).rejects.toBe(rollback);
  });
});
