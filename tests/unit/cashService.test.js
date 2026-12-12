import { describe, expect, it } from 'vitest';
import { summarizeCash } from '../../src/services/cashService.js';
import { cashCloseSchema, cashMoveSchema, cashReportSchema } from '../../src/validators/cashSchemas.js';

describe('caixa', () => {
  it('separa dinheiro fisico, pagamentos digitais, troco liquido e movimentos manuais', () => {
    const groups = [
      { tipo: 'RECEBIMENTO', origem: 'COMANDA', metodo: 'DINHEIRO', valor: '35.50' },
      { tipo: 'RECEBIMENTO', origem: 'INFINITEPAY', metodo: 'PIX_ONLINE', valor: '100.00' },
      { tipo: 'RECEBIMENTO', origem: 'ENTREGA', metodo: 'CREDITO', valor: '50.00' },
      { tipo: 'ESTORNO', origem: 'RETIRADA', metodo: 'DINHEIRO', valor: '10.00' },
      { tipo: 'SUPRIMENTO', origem: 'CAIXA', metodo: 'DINHEIRO', valor: '20.00' },
      { tipo: 'SANGRIA', origem: 'CAIXA', metodo: 'DINHEIRO', valor: '40.00' },
    ];
    expect(summarizeCash({ saldo_inicial: '100.00' }, groups)).toEqual({ dinheiro_esperado: '105.50', recebimentos: '185.50', estornos: '10.00', sangrias: '40.00', suprimentos: '20.00', liquido: '175.50' });
  });
  it('preserva saldo negativo para conferencia', () => {
    expect(summarizeCash({ saldo_inicial: '0.00' }, [{ tipo: 'ESTORNO', origem: 'ENTREGA', metodo: 'DINHEIRO', valor: '10.00' }]).dinheiro_esperado).toBe('-10.00');
  });
  it('exige revisao de movimentos nas operacoes financeiras', () => {
    const move = { chave: 'c2157dc2-0635-4ac9-9f82-72089935767e', versao: 1, tipo: 'SANGRIA', valor: '50.00', motivo: 'Teste' };
    expect(cashMoveSchema.safeParse(move).success).toBe(false);
    expect(cashMoveSchema.safeParse({ ...move, revisao_movimentos: 0 }).success).toBe(true);
    expect(cashMoveSchema.safeParse({ ...move, revisao_movimentos: -1 }).success).toBe(false);
    expect(cashCloseSchema.safeParse({ versao: 1, dinheiro_contado: '0.00', dinheiro_esperado: '0.00' }).success).toBe(false);
  });
  it('limita periodo e valida valores', () => {
    expect(cashReportSchema.safeParse({ data_inicio: '2026-01-01', data_fim: '2026-12-31' }).success).toBe(true);
    expect(cashReportSchema.safeParse({ data_inicio: '2026-01-01', data_fim: '2028-01-01' }).success).toBe(false);
    expect(cashCloseSchema.safeParse({ versao: 1, revisao_movimentos: 0, dinheiro_contado: '0.001', dinheiro_esperado: '0.00' }).success).toBe(false);
  });
});
