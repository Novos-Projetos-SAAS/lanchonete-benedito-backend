import { describe, expect, it } from 'vitest';
import { assertLocalTransition } from '../../src/services/tabOrderService.js';
import { receiptLines } from '../../src/printing/receiptFormatter.js';
import { canReadAttendance, canUseAdminSocket } from '../../src/realtime/socket.js';
import { isOperationallyReleased } from '../../src/payments/orderPaymentPolicy.js';
import { tabProductionSchema, tabOrderCancelSchema } from '../../src/validators/tabSchemas.js';

describe('producao presencial', () => {
  it.each([['PENDENTE','EM_PREPARO'], ['EM_PREPARO','PRONTO_PARA_RETIRADA'], ['PRONTO_PARA_RETIRADA','ENTREGUE']])('permite %s -> %s', (from, to) => {
    expect(() => assertLocalTransition(from, to)).not.toThrow();
  });
  it.each([['PENDENTE','ENTREGUE'], ['EM_PREPARO','PENDENTE'], ['ENTREGUE','EM_PREPARO'], ['CANCELADO','PENDENTE']])('bloqueia %s -> %s', (from, to) => {
    expect(() => assertLocalTransition(from, to)).toThrow(expect.objectContaining({ code: 'TAB_ORDER_STATUS_INVALID' }));
  });
  it('exige versoes e valida confirmacao explicita', () => {
    expect(tabProductionSchema.safeParse({ versao: 1, versao_pedido: 2, status: 'EM_PREPARO' }).success).toBe(true);
    expect(tabProductionSchema.safeParse({ versao: 1, status: 'EM_PREPARO' }).success).toBe(false);
    expect(tabOrderCancelSchema.safeParse({ versao: 1, versao_pedido: 2, motivo: 'QA', cozinha_ciente: 'true' }).success).toBe(false);
  });
  it('identifica lancamento local sem simular recebimento ou telefone', () => {
    const text = receiptLines({ id: '10', comanda_id: '8', mesa_numero_lancamento: '05', tipo_entrega: 'CONSUMO_LOCAL', cliente_nome: 'QA', total: '20.00', itens: [] }, { columns: 48 }).join('\n');
    expect(text).toContain('CONSUMO LOCAL - COMANDA #8');
    expect(text).toContain('Mesa no lancamento: 05');
    expect(text).toContain('LANCAMENTO - NAO E RECIBO');
    expect(text).not.toContain('Telefone:');
    expect(text).not.toContain('PAGO ONLINE');
  });
  it('bloqueia operacao de pedido local cancelado sem mudar a politica tradicional', () => {
    expect(isOperationallyReleased({ comanda_id: '8', fluxo_pagamento: 'TRADICIONAL', status: 'CANCELADO' })).toBe(false);
    expect(isOperationallyReleased({ comanda_id: '8', fluxo_pagamento: 'TRADICIONAL', status: 'PENDENTE' })).toBe(true);
    expect(isOperationallyReleased({ fluxo_pagamento: 'TRADICIONAL', status: 'CANCELADO' })).toBe(true);
  });
  it('autoriza a sala de atendimento sem exigir leitura dos pedidos convencionais', () => {
    expect(canUseAdminSocket({ permissoes: ['mesas.listar'] })).toBe(true);
    expect(canReadAttendance({ permissoes: ['comandas.listar'] })).toBe(true);
    expect(canReadAttendance({ permissoes: ['pedidos.listar'] })).toBe(false);
    expect(canUseAdminSocket({ permissoes: [] })).toBe(false);
  });
});
