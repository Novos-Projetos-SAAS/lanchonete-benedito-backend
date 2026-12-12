import { describe, expect, it } from 'vitest';
import { BEVERAGE_IMAGES, apply } from '../../src/database/seeds/versions/007_imagens_bebidas_castro_pires.js';

const env = { CATALOG_IMAGE_BASE_URL: 'https://lanchonete-benedito.vercel.app' };
const products = () => BEVERAGE_IMAGES.map((image, index) => ({
  id: index + 100,
  categoria_id: 4,
  nome: image.nome,
  imagem_url: null,
  preco_base: '12.00',
  ativo: true,
}));

function fakeTrx(items, categories = [{ id: 4, slug: 'bebidas' }]) {
  const updates = [];
  const trx = (table) => {
    if (table === 'categorias_produtos') return { select: () => ({ whereNull: async () => categories }) };
    if (table !== 'produtos') throw new Error('Unexpected table: ' + table);
    return {
      select: () => ({ whereNull: async () => items }),
      where: ({ id }) => ({
        whereRaw: (condition) => {
          expect(condition).toBe("NULLIF(BTRIM(imagem_url), '') IS NULL");
          return { update: async ({ imagem_url }) => {
            const item = items.find((candidate) => candidate.id === id);
            if (item.imagem_url?.trim()) return 0;
            item.imagem_url = imagem_url;
            updates.push({ id, imagem_url });
            return 1;
          } };
        },
      }),
    };
  };
  return { trx, updates };
}

describe('seed de imagens das bebidas Castro Pires', () => {
  it('mapeia dez nomes e caminhos distintos de bebidas', () => {
    expect(BEVERAGE_IMAGES).toHaveLength(10);
    expect(new Set(BEVERAGE_IMAGES.map(({ nome }) => nome)).size).toBe(10);
    expect(new Set(BEVERAGE_IMAGES.map(({ path }) => path)).size).toBe(10);
    expect(BEVERAGE_IMAGES.every(({ path }) => path.startsWith('/images/produtos/bebidas/') && path.endsWith('.webp'))).toBe(true);
  });

  it('preenche só URLs vazias, preserva dados comerciais e é idempotente', async () => {
    const items = products();
    items[0].imagem_url = 'https://fotos.exemplo.com/manual.webp';
    items[1].imagem_url = '   ';
    const commercial = items.map(({ imagem_url: _imagem_url, ...rest }) => rest);
    const { trx, updates } = fakeTrx(items);
    expect(await apply(trx, { env })).toEqual({ mapeados: 10, atualizados: 9, preservados: 1, pendentes: [] });
    expect(items[0].imagem_url).toBe('https://fotos.exemplo.com/manual.webp');
    expect(items[1].imagem_url).toContain('/coca-cola-zero-lata-350ml.webp');
    expect(items.map(({ imagem_url: _imagem_url, ...rest }) => rest)).toEqual(commercial);
    expect(await apply(trx, { env })).toEqual({ mapeados: 10, atualizados: 0, preservados: 10, pendentes: [] });
    expect(updates).toHaveLength(9);
  });

  it('interrompe antes de alterar qualquer URL se faltar categoria ou produto', async () => {
    const missingCategory = fakeTrx(products(), []);
    await expect(apply(missingCategory.trx, { env })).rejects.toThrow('Categoria bebidas ausente');
    expect(missingCategory.updates).toHaveLength(0);

    const missingProduct = fakeTrx(products().slice(1));
    await expect(apply(missingProduct.trx, { env })).rejects.toThrow('Associação de bebidas pendente');
    expect(missingProduct.updates).toHaveLength(0);
  });
});
