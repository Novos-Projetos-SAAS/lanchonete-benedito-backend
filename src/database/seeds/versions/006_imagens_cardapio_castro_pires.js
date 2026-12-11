export const IMAGE_PRODUCTS = Object.freeze([
  { categoria: 'lanches', nome: 'X-Tudo', path: '/images/produtos/lanches/x-tudo.webp' },
  { categoria: 'lanches', nome: 'X-Salada', path: '/images/produtos/lanches/x-salada.webp' },
  { categoria: 'lanches', nome: 'X-Búrguer', path: '/images/produtos/lanches/x-burguer.webp' },
  { categoria: 'lanches', nome: 'X-Egg', path: '/images/produtos/lanches/x-egg.webp' },
  { categoria: 'lanches', nome: 'X-Bacon', path: '/images/produtos/lanches/x-bacon.webp' },
  { categoria: 'lanches', nome: 'X-Calabresa', path: '/images/produtos/lanches/x-calabresa.webp' },
  { categoria: 'lanches', nome: 'Big X-Búrguer Duplo', path: '/images/produtos/lanches/big-x-burguer-duplo.webp' },
  { categoria: 'pizzas', nome: 'Vegetariana', path: '/images/produtos/pizzas/vegetariana.webp' },
  { categoria: 'pizzas', nome: 'Brócolis', path: '/images/produtos/pizzas/brocolis.webp' },
  { categoria: 'pizzas', nome: 'Brócolis Especial', path: '/images/produtos/pizzas/brocolis-especial.webp' },
  { categoria: 'pizzas', nome: 'Frango com Catupiry', path: '/images/produtos/pizzas/frango-com-catupiry.webp' },
  { categoria: 'pizzas', nome: 'Frango Especial com Cheddar', path: '/images/produtos/pizzas/frango-especial-com-cheddar.webp' },
  { categoria: 'pizzas', nome: 'Baiana', path: '/images/produtos/pizzas/baiana.webp' },
  { categoria: 'pizzas', nome: 'Calabresa', path: '/images/produtos/pizzas/calabresa.webp' },
  { categoria: 'pizzas', nome: 'Peruana', path: '/images/produtos/pizzas/peruana.webp' },
  { categoria: 'pizzas', nome: 'Napolitana', path: '/images/produtos/pizzas/napolitana.webp' },
  { categoria: 'pizzas', nome: 'Mista', path: '/images/produtos/pizzas/mista.webp' },
  { categoria: 'pizzas', nome: 'Mussarela', path: '/images/produtos/pizzas/mussarela.webp' },
  { categoria: 'pizzas', nome: 'Portuguesa', path: '/images/produtos/pizzas/portuguesa.webp' },
  { categoria: 'pizzas', nome: 'Moda da Casa', path: '/images/produtos/pizzas/moda-da-casa.webp' },
  { categoria: 'pizzas', nome: 'Palmito', path: '/images/produtos/pizzas/palmito.webp' },
  { categoria: 'porcoes', nome: 'Costelinha suína', path: '/images/produtos/porcoes/costelinha-suina.webp' },
  { categoria: 'porcoes', nome: 'Frango a passarinho', path: '/images/produtos/porcoes/frango-a-passarinho.webp' },
  { categoria: 'porcoes', nome: 'Coração de frango', path: '/images/produtos/porcoes/coracao-de-frango.webp' },
  { categoria: 'porcoes', nome: 'Batata frita', path: '/images/produtos/porcoes/batata-frita.webp' },
  { categoria: 'porcoes', nome: 'Anéis de cebola', path: '/images/produtos/porcoes/aneis-de-cebola.webp' },
  { categoria: 'porcoes', nome: 'Cupim casqueirado', path: '/images/produtos/porcoes/cupim-casqueirado.webp' },
  { categoria: 'porcoes', nome: 'Costela desossada', path: '/images/produtos/porcoes/costela-desossada.webp' },
  { categoria: 'porcoes', nome: 'Mandioca frita', path: '/images/produtos/porcoes/mandioca-frita.webp' },
]);

export function catalogImageBaseUrl(env = process.env) {
  const value = env.CATALOG_IMAGE_BASE_URL?.trim();
  if (!value) throw new Error('CATALOG_IMAGE_BASE_URL deve conter a origem HTTPS pública do frontend Castro Pires.');
  let url;
  try { url = new URL(value); } catch { throw new Error('CATALOG_IMAGE_BASE_URL inválida.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('CATALOG_IMAGE_BASE_URL deve ser uma origem HTTPS sem caminho, query ou fragmento.');
  }
  return url.origin;
}

const key = (categoria, nome) => JSON.stringify([categoria, nome]);

export async function apply(trx, { env = process.env } = {}) {
  const baseUrl = catalogImageBaseUrl(env);
  const categories = await trx('categorias_produtos').select('id', 'slug').whereNull('deletado_em');
  const products = await trx('produtos').select('id', 'categoria_id', 'nome', 'imagem_url').whereNull('deletado_em');
  const categoriesBySlug = new Map();
  for (const category of categories) {
    const slug = category.slug.toLowerCase();
    categoriesBySlug.set(slug, [...(categoriesBySlug.get(slug) || []), category]);
  }
  const productsByKey = new Map();
  for (const product of products) {
    const productKey = key(String(product.categoria_id), product.nome);
    productsByKey.set(productKey, [...(productsByKey.get(productKey) || []), product]);
  }
  const pending = [];
  const matched = [];
  for (const image of IMAGE_PRODUCTS) {
    const categoryMatches = categoriesBySlug.get(image.categoria) || [];
    const productMatches = categoryMatches.length === 1
      ? productsByKey.get(key(String(categoryMatches[0].id), image.nome)) || []
      : [];
    if (categoryMatches.length !== 1 || productMatches.length !== 1) {
      pending.push(image.categoria + ' / ' + image.nome + ' (categorias=' + categoryMatches.length + ', produtos=' + productMatches.length + ')');
      continue;
    }
    matched.push({ image, product: productMatches[0] });
  }
  if (pending.length) throw new Error('Associação de imagens pendente; nenhuma URL foi alterada: ' + pending.join('; '));
  let updated = 0;
  let preserved = 0;
  for (const { image, product } of matched) {
    if (product.imagem_url?.trim()) { preserved++; continue; }
    const imagem_url = new URL(image.path, baseUrl).href;
    updated += await trx('produtos').where({ id: product.id })
      .whereRaw("NULLIF(BTRIM(imagem_url), '') IS NULL")
      .update({ imagem_url });
  }
  return { mapeados: IMAGE_PRODUCTS.length, atualizados: updated, preservados: preserved, pendentes: pending };
}
