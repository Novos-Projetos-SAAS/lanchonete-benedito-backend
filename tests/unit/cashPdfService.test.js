import { describe, expect, it } from 'vitest';
import { closingPdf, periodPdf } from '../../src/services/cashPdfService.js';

describe('relatorios PDF de caixa', () => {
  it('gera PDF de fechamento e de periodo sem dados, sem alterar o banco', async () => {
    const caixa = { id: '1', aberto_em: new Date(), fechado_em: new Date(), aberto_por: '1', fechado_por: '1', saldo_inicial: '100.00', dinheiro_contado: '100.00', diferenca: '0.00' };
    const resumo = { recebimentos: '0.00', estornos: '0.00', liquido: '0.00', sangrias: '0.00', suprimentos: '0.00', dinheiro_esperado: '100.00' };
    expect((await closingPdf({ caixa, resumo, movimentos: [] })).subarray(0,5).toString()).toBe('%PDF-');
    expect((await periodPdf({ movimentos: [], fechamentos: [] }, { data_inicio: '2026-12-11', data_fim: '2026-12-11' })).subarray(0,5).toString()).toBe('%PDF-');
  });
});
