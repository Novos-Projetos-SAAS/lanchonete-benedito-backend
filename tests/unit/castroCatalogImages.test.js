import { describe, expect, it } from 'vitest';
import { IMAGE_PRODUCTS, apply, catalogImageBaseUrl } from '../../src/database/seeds/versions/006_imagens_cardapio_castro_pires.js';

const env = { CATALOG_IMAGE_BASE_URL: 'https://lanchonete-benedito.vercel.app' };
const categories = [
  { id: 11, slug: 'lanches' },
  { id: 12, slug: 'pizzas' },
  { id: 13, slug: 'porcoes' },
];
const categoryId = new Map(categories.map((category) => [category.slug, category.id]));

function fakeTrx(products, list = categories) {
  const updates = [];
  const trx = (table) => {
    if (table === 'categorias_produtos') return {
      select: () => ({ whereNull: async () => list }),
    };
    if (table !== 'produtos') throw new Error('Unexpected table: ' + table);
    return {
      select: () => ({ whereNull: async () => products }),
      where: ({ id }) => ({
        whereRaw: (condition) => {
          expect(condition).toBe("NULLIF(BTRIM(imagem_url), '') IS NULL");
          return { update: async ({ imagem_url }) => {
            const product = products.find((item) => item.id === id);
            if (product.imagem_url?.trim()) return 0;
            updates.push({ id, imagem_url });
            product.imagem_url = imagem_url;
            return 1;
          } };
        },
      }),
    };
  };
  return { trx, updates };
}

function catalog() {
  return IMAGE_PRODUCTS.map((image, index) => ({
    id: index + 100,
    categoria_id: categoryId.get(image.categoria),
    nome: image.nome,
    imagem_url: null,
    preco_base: '19.90',
    ativo: true,
    disponivel_hoje: true,
  }));
}

describe('seed de imagens Castro Pires', () => {
  it('mapeia arquivos distintos por categoria e nome', () => {
    expect(IMAGE_PRODUCTS).toHaveLength(29);
    expect(new Set(IMAGE_PRODUCTS.map(({ categoria, nome }) => JSON.stringify([categoria, nome]))).size).toBe(29);
    expect(new Set(IMAGE_PRODUCTS.map(({ path }) => path)).size).toBe(29);
    expect(IMAGE_PRODUCTS.every(({ path }) => path.startsWith('/images/produtos/') && path.endsWith('.webp'))).toBe(true);
  });

  it('exige origem HTTPS pública sem caminho', () => {
    expect(catalogImageBaseUrl(env)).toBe('https://lanchonete-benedito.vercel.app');
    for (const value of [undefined, 'http://localhost:3000', 'https://example.com/imagens', 'https://example.com?x=1']) {
      expect(() => catalogImageBaseUrl({ CATALOG_IMAGE_BASE_URL: value })).toThrow();
    }
  });

  it('associa somente imagens vazias, preserva URLs manuais e dados comerciais e é idempotente', async () => {
    const products = catalog();
    products[0].imagem_url = 'https://fotos.exemplo.com/manual.webp';
    products[1].imagem_url = '   ';
    const commercial = products.map(({ imagem_url: _imagem_url, ...rest }) => rest);
    const { trx, updates } = fakeTrx(products);
    const first = await apply(trx, { env });
    expect(first).toEqual({ mapeados: 29, atualizados: 28, preservados: 1, pendentes: [] });
    expect(products[0].imagem_url).toBe('https://fotos.exemplo.com/manual.webp');
    expect(products[1].imagem_url).toContain('/images/produtos/lanches/x-salada.webp');
    expect(products.map(({ imagem_url: _imagem_url, ...rest }) => rest)).toEqual(commercial);
    const second = await apply(trx, { env });
    expect(second).toEqual({ mapeados: 29, atualizados: 0, preservados: 29, pendentes: [] });
    expect(updates).toHaveLength(28);
  });

  it('bloqueia toda a associação quando um produto não existe ou há duplicidade', async () => {
    for (const change of [
      (items) => items.slice(1),
      (items) => [...items, { ...items[0], id: 999 }],
    ]) {
      const { trx, updates } = fakeTrx(change(catalog()));
      await expect(apply(trx, { env })).rejects.toThrow('Associação de imagens pendente');
      expect(updates).toHaveLength(0);
    }
  });
});
