import { describe, expect, it } from 'vitest';
import { priceOrder } from '../../src/services/orderPricingService.js';

const product = {
  id: '1',
  nome: 'Hambúrguer QA',
  tipo: 'LANCHE',
  categoria_nome: 'Lanches',
  preco_base: '18.00',
  ativo: true,
  disponivel_hoje: true,
  categoria_ativa: true,
};

const frenchBread = {
  id: '4',
  produto_id: product.id,
  nome: 'Pão francês',
  acrescimo: '1.50',
  ativo: true,
  vinculo_ativo: true,
};

function price({ selectedBread, breads } = {}) {
  const item = { produto_id: product.id, quantidade: 2, adicionais: [] };
  if (selectedBread !== undefined) item.tipo_pao_id = selectedBread;
  return priceOrder(
    { tipo_entrega: 'RETIRADA', itens: [item] },
    { products: [product], additionals: [], paymentMethod: { codigo: 'PIX' }, breads },
    {},
  );
}

describe('precificação de pães vinculados aos produtos', () => {
  it('exige uma base vinculada à caipirinha e mantém o preço nas duas escolhas', () => {
    const drink = { ...product, nome: 'Caipirinha de 500 ml', tipo: 'BEBIDA', categoria_nome: 'Bebidas', preco_base: '30.00' };
    const bases = [
      { ...frenchBread, nome: 'Velho Barreiro', acrescimo: '0.00' },
      { ...frenchBread, id: '5', nome: 'Vodka', acrescimo: '0.00' },
    ];
    const catalog = { products: [drink], additionals: [], paymentMethod: { codigo: 'PIX' }, breads: bases };
    const input = { tipo_entrega: 'RETIRADA', itens: [{ produto_id: drink.id, quantidade: 1, adicionais: [] }] };
    expect(() => priceOrder(input, catalog, {})).toThrow(/Escolha uma base/);
    for (const { id, nome } of bases) {
      expect(priceOrder({ ...input, itens: [{ ...input.itens[0], tipo_pao_id: id }] }, catalog, {}))
        .toMatchObject({ total: '30.00', items: [{ tipo_pao_nome_snapshot: nome }] });
    }
  });

  it('mantém o preço base e aceita produtos sem opções de pão', () => {
    expect(price()).toMatchObject({ total: '36.00', items: [{ preco_unitario: '18.00', subtotal: '36.00' }] });
    expect(price({ breads: [{ ...frenchBread, ativo: false }] }).total).toBe('36.00');
  });

  it('cobra o acréscimo por unidade e grava os dados do pão no item', () => {
    expect(price({ selectedBread: frenchBread.id, breads: [frenchBread] })).toMatchObject({
      total: '39.00',
      items: [{
        tipo_pao_id: frenchBread.id,
        tipo_pao_nome_snapshot: 'Pão francês',
        acrescimo_pao_snapshot: '1.50',
        preco_base_snapshot: '18.00',
        preco_unitario: '19.50',
        subtotal: '39.00',
      }],
    });
  });

  it('exige a seleção quando o produto tem pão disponível', () => {
    expect(() => price({ breads: [frenchBread] }))
      .toThrow(expect.objectContaining({ code: 'BREAD_REQUIRED', statusCode: 422 }));
  });

  it('rejeita um pão que pertence ao vínculo de outro produto', () => {
    const otherBread = { ...frenchBread, id: '5', produto_id: '10' };
    expect(() => price({ selectedBread: otherBread.id, breads: [frenchBread, otherBread] }))
      .toThrow(expect.objectContaining({ code: 'BREAD_UNAVAILABLE', statusCode: 422 }));
  });
});
