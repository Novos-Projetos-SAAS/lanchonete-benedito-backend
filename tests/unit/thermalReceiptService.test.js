import { describe, expect, it } from 'vitest';
import { tabReceiptLines, thermalPdf, cashReceiptLines } from '../../src/services/thermalReceiptService.js';
describe('comprovantes termicos', () => {
  it('preserva itens e estorno no comprovante e gera PDF na largura pedida', async () => {
    const data = { comanda: { id: '1', total: '22.00', aberto_em: new Date(), mesa_numero: '1' },
      pedidos: [{ id: '2', status: 'ENTREGUE', itens: [{ quantidade: 2, produto_nome_snapshot: 'Palmito', categoria_nome_snapshot: 'Pizzas', tipo_produto_snapshot: 'PIZZA', subtotal: '22.00', adicionais: [] }] }],
      fechamento: { recebido_em: new Date(), usuario_id: '1', pagamentos: [{ metodo_codigo_snapshot: 'PIX', metodo_nome_snapshot: 'Pix', valor: '22.00' }], estorno: { total: '22.00', estornado_em: new Date(), caixa_id: '2', usuario_id: '1', motivo: 'QA' } } };
    const lines = tabReceiptLines(data);
    expect(lines.join(' ')).toContain('2x Pizzas - Palmito');
    expect(lines.join(' ')).toContain('ESTORNO INTEGRAL');
    for (const width of ['58','80']) {
      const pdf = await thermalPdf(lines, width);
      expect(pdf.subarray(0,5).toString()).toBe('%PDF-');
      const mediaBox = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf.toString('latin1'));
      expect(Number(mediaBox?.[1])).toBeCloseTo(Number(width) * 72 / 25.4, 2);
    }
    expect(() => thermalPdf(lines, '90')).toThrow();
  });
  it('inclui diferença e motivo no fechamento', () => {
    const lines = cashReceiptLines({ caixa: { id: '1', saldo_inicial: '100.00', dinheiro_esperado: '100.00', dinheiro_contado: '95.00', diferenca: '-5.00', motivo_diferenca: 'QA' }, resumo: {}, grupos: [] });
    expect(lines.join(' ')).toContain('Motivo: QA');
  });
});
