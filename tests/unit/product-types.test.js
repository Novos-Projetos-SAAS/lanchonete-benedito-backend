import { describe, it, expect } from 'vitest';
import { openapi } from '../../src/docs/openapi.js';
import { parseReportFilters } from '../../src/services/reportRegistry.js';
import { priceOrder } from '../../src/services/orderPricingService.js';
import { createOrderSchema, productSchema } from '../../src/validators/schemas.js';

const product = { id: '1', nome: 'Pastel de Frango', tipo: 'PASTEL', categoria_nome: 'Pastéis salgados', preco_base: '18.00', ativo: true, disponivel_hoje: true, categoria_ativa: true, categoria_deletada_em: null, deletado_em: null };
const baseOrder = { cliente: { nome: 'Pessoa Teste', telefone: '18999999999' }, tipo_entrega: 'RETIRADA', metodo_pagamento_id: '1', itens: [{ produto_id: '1', quantidade: 2, adicionais: [{ adicional_id: '2', quantidade: 1 }] }], precisa_troco: false };
const catalog = { products: [product], additionals: [{ id: '2', produto_id: '1', nome: 'Queijo extra', preco: '3.00', ativo: true, disponivel_hoje: true, vinculo_ativo: true, max_quantidade_por_item: 3 }], paymentMethod: { id: '1', codigo: 'PIX', nome: 'Pix' } };

describe('fluxo de produto sem pão', () => {
  it('calcula produto e adicional com quantidade e valores monetários em centavos', () => {
    const result = priceOrder(baseOrder, catalog, { taxa_entrega: '5.00' });
    expect(result.subtotal).toBe('42.00');
    expect(result.total).toBe('42.00');
    expect(result.items[0].adicionais[0].subtotal).toBe('6.00');
    expect(Object.keys(result.items[0])).not.toContain('tipo_pao_id');
  });
  it('aceita pedidos com e sem tipo_pao_id', () => {
    expect(createOrderSchema.safeParse(baseOrder).success).toBe(true);
    const withBread = structuredClone(baseOrder);
    withBread.itens[0].tipo_pao_id = '2';
    expect(createOrderSchema.safeParse(withBread).success).toBe(true);
  });
});

describe('tipos de produto', () => {
  const productInput = { categoria_id: '1', nome: 'Produto de teste', preco_base: '12.00' };
  const supportedTypes = ['LANCHE', 'PIZZA', 'PORCAO', 'BEBIDA', 'SUCO', 'SOBREMESA', 'ACAI', 'PASTEL', 'OUTRO'];

  it.each(supportedTypes)('aceita %s no cadastro de produtos', (tipo) => {
    expect(productSchema.safeParse({ ...productInput, tipo }).success).toBe(true);
  });

  it('rejeita CREPE no cadastro de produtos', () => {
    expect(productSchema.safeParse({ ...productInput, tipo: 'CREPE' }).success).toBe(false);
  });

  it('documenta os tipos aceitos no OpenAPI', () => {
    expect(openapi.components.schemas.Product.properties.tipo.enum).toEqual(supportedTypes);
  });

  it.each(['listagem_produtos', 'ranking_produtos'])('valida o tipo no relatório %s', (code) => {
    expect(parseReportFilters(code, { tipo: 'LANCHE' })).toMatchObject({ tipo: 'LANCHE' });
    expect(() => parseReportFilters(code, { tipo: 'CREPE' })).toThrow('Filtros do relatório são inválidos.');
  });
});
