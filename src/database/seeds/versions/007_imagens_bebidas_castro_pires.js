import { catalogImageBaseUrl } from './006_imagens_cardapio_castro_pires.js';

export const BEVERAGE_IMAGES = Object.freeze([
  { nome: 'Coca-Cola 350 ml', path: '/images/produtos/bebidas/agua-e-refrigerantes/coca-cola-lata-350ml.webp' },
  { nome: 'Coca-Cola Zero', path: '/images/produtos/bebidas/agua-e-refrigerantes/coca-cola-zero-lata-350ml.webp' },
  { nome: 'Fanta Laranja', path: '/images/produtos/bebidas/agua-e-refrigerantes/fanta-laranja-350ml.webp' },
  { nome: 'Fanta Uva', path: '/images/produtos/bebidas/agua-e-refrigerantes/fanta-uva-350ml.webp' },
  { nome: 'Guaraná Antarctica', path: '/images/produtos/bebidas/agua-e-refrigerantes/guarana-antarctica-350ml.webp' },
  { nome: 'Skol', path: '/images/produtos/bebidas/cervejas/skol-lata-350ml.webp' },
  { nome: 'Brahma', path: '/images/produtos/bebidas/cervejas/brahma-lata-350ml.webp' },
  { nome: 'Crystal', path: '/images/produtos/bebidas/cervejas/crystal-lata-350ml.webp' },
  { nome: 'Original', path: '/images/produtos/bebidas/cervejas/original-lata-350ml.webp' },
  { nome: 'Heineken', path: '/images/produtos/bebidas/cervejas/heineken-lata-350ml.webp' },
]);

export async function apply(trx, { env = process.env } = {}) {
  const baseUrl = catalogImageBaseUrl(env);
  const categories = await trx('categorias_produtos').select('id', 'slug').whereNull('deletado_em');
  const beverageCategories = categories.filter((category) => category.slug.toLowerCase() === 'bebidas');
  if (beverageCategories.length !== 1) throw new Error('Categoria bebidas ausente ou duplicada; nenhuma URL foi alterada.');

  const products = await trx('produtos').select('id', 'categoria_id', 'nome', 'imagem_url').whereNull('deletado_em');
  const categoryId = String(beverageCategories[0].id);
  const matched = [];
  const pending = [];
  for (const image of BEVERAGE_IMAGES) {
    const matches = products.filter((product) => String(product.categoria_id) === categoryId && product.nome === image.nome);
    if (matches.length !== 1) {
      pending.push(image.nome + ' (produtos=' + matches.length + ')');
      continue;
    }
    matched.push({ image, product: matches[0] });
  }
  if (pending.length) throw new Error('Associação de bebidas pendente; nenhuma URL foi alterada: ' + pending.join('; '));

  let updated = 0;
  let preserved = 0;
  for (const { image, product } of matched) {
    if (product.imagem_url?.trim()) { preserved++; continue; }
    const imagem_url = new URL(image.path, baseUrl).href;
    updated += await trx('produtos').where({ id: product.id })
      .whereRaw("NULLIF(BTRIM(imagem_url), '') IS NULL")
      .update({ imagem_url });
  }
  return { mapeados: BEVERAGE_IMAGES.length, atualizados: updated, preservados: preserved, pendentes: pending };
}
