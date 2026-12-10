import { describe, expect, it } from 'vitest';
import { formatHtmlReceipt, formatTextReceipt } from '../../src/printing/receiptFormatter.js';

const order = {
  id: '42',
  criado_em: new Date('2026-11-29T14:00:00.000Z'),
  cliente_nome: 'Cliente',
  cliente_telefone: '14999999999',
  tipo_entrega: 'RETIRADA',
  subtotal: '30.00',
  taxa_entrega: '0.00',
  total: '30.00',
  metodo_pagamento_nome_snapshot: 'Pix',
  itens: [
    { quantidade: 2, produto_nome_snapshot: 'Calabresa', categoria_nome_snapshot: 'Pastéis salgados', tipo_produto_snapshot: 'PASTEL', subtotal: '20.00', adicionais: [] },
    { quantidade: 1, produto_nome_snapshot: 'Calabresa', categoria_nome_snapshot: 'Pizzas salgadas', tipo_produto_snapshot: 'PIZZA', subtotal: '10.00', adicionais: [] },
  ],
};

describe('categoria nos itens da comanda', () => {
  it.each([32, 48])('identifica categorias de produtos homonimos em bobina de %i colunas', (columns) => {
    const text = formatTextReceipt(order, { columns });
    const unwrapped = text.replace(/\s+/g, ' ');
    expect(unwrapped).toContain('2x Pastéis salgados - Calabresa Total do item: R$ 20,00');
    expect(unwrapped).toContain('1x Pizzas salgadas - Calabresa Total do item: R$ 10,00');
  });

  it('preserva tipo como alternativa em snapshot antigo sem nome de categoria', () => {
    const text = formatTextReceipt({
      ...order, itens: [{ quantidade: 2, produto_nome_snapshot: 'Calabresa', tipo_produto_snapshot: 'PASTEL', subtotal: '20.00', adicionais: [] }],
    });
    expect(text.replace(/\s+/g, ' ')).toContain('2x PASTEL - Calabresa Total do item: R$ 20,00');
  });

  it.each([32, 48])('distingue adicional pago de item duplicado na bobina de %i colunas', (columns) => {
    const pizzaOrder = {
      ...order,
      subtotal: '71.00',
      total: '71.00',
      itens: [
        {
          quantidade: 1,
          produto_nome_snapshot: 'Calabresa',
          categoria_nome_snapshot: 'Pizzas salgadas',
          preco_base_snapshot: '52.00',
          subtotal: '57.00',
          adicionais: [{ quantidade_por_unidade: 1, nome_snapshot: 'Calabresa', subtotal: '5.00' }],
        },
        {
          quantidade: 1,
          produto_nome_snapshot: 'Suco de Maracujá',
          categoria_nome_snapshot: 'Sucos naturais',
          subtotal: '14.00',
          adicionais: [],
        },
      ],
    };
    const text = formatTextReceipt(pizzaOrder, { columns });
    expect(text).toContain('1x Pizzas salgadas - Calabresa');
    expect(text).toContain('Adicional: 1x Calabresa');
    expect(text).toContain('Acrescimo: R$ 5,00');
    expect(text).toContain('Total do item: R$ 57,00');
    expect(text).toContain('Total do item: R$ 14,00');
    expect(text).not.toContain('+ 1x Calabresa');
    expect(text).toMatch(/Total do item: R\$ 57,00\n\n1x Sucos naturais/);
    expect(text).toContain('TOTAL: R$ 71,00');
  });

  it('indica quando o adicional e aplicado a cada unidade', () => {
    const text = formatTextReceipt({
      ...order,
      itens: [{
        quantidade: 2,
        produto_nome_snapshot: 'Calabresa',
        categoria_nome_snapshot: 'Pastéis salgados',
        subtotal: '30.00',
        adicionais: [{ quantidade_por_unidade: 1, nome_snapshot: 'Queijo', subtotal: '10.00' }],
      }],
    });
    expect(text).toContain('Adicional: 1x Queijo por unidade');
    expect(text).toContain('Acrescimo: R$ 10,00');
  });

  it('aplica categoria tambem na comanda HTML', () => {
    expect(formatHtmlReceipt(order)).toContain('Pastéis salgados');
    expect(formatHtmlReceipt(order)).toContain('Pizzas salgadas');
  });

  it('usa texto ampliado e destaca pedido e total na bobina de 58 mm', () => {
    const html = formatHtmlReceipt(order);
    expect(html).toContain('font:14px/1.35');
    expect(html).toContain('strong{font-size:16px}');
    expect(html).toContain('<strong>PEDIDO #42</strong>');
    expect(html).toContain('<strong>TOTAL: R$ 30,00</strong>');
    const lines = [...html.matchAll(/<div>(.*?)<\/div>/g)].map((match) => match[1]);
    expect(lines).toContain('-'.repeat(23));
    expect(lines).not.toContain('-'.repeat(32));
  });
});
