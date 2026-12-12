/* global process, URL */
import knex from 'knex';
import configs from '../knexfile.js';
import { assertSafeTestDatabase } from '../src/database/testGuard.js';
import { IMAGE_PRODUCTS } from '../src/database/seeds/versions/006_imagens_cardapio_castro_pires.js';
import { BEVERAGE_IMAGES } from '../src/database/seeds/versions/007_imagens_bebidas_castro_pires.js';

const destination = new URL(process.env.DATABASE_TEST_URL ?? '');
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.NODE_ENV !== 'test' ||
    destination.hostname !== '127.0.0.1' || destination.port !== '54329' || destination.pathname !== '/benedito_test_ci') {
  throw new Error('Fixture restrita ao PostgreSQL local descartavel do workflow.');
}
await assertSafeTestDatabase(process.env.DATABASE_TEST_URL, process.env.DATABASE_URL);
const db = knex(configs.test);
try {
  await db.transaction(async (trx) => {
    for (const table of ['categorias_produtos', 'produtos', 'tipos_pao']) {
      const row = await trx(table).count('* as total').first();
      if (Number(row.total) !== 0) throw new Error('Fixture exige catalogo vazio antes das seeds.');
    }
    for (const [slug, tipo] of [['lanches','LANCHE'],['pizzas','PIZZA'],['porcoes','PORCAO']]) {
      const [category] = await trx('categorias_produtos').insert({ nome: slug, slug }).returning('id');
      await trx('produtos').insert(IMAGE_PRODUCTS.filter((image) => image.categoria === slug).map((image) => ({
        categoria_id: category.id, nome: image.nome, tipo, ativo: false, disponivel_hoje: false,
      })));
    }
    const [beverages] = await trx('categorias_produtos').insert({ nome: 'Bebidas', slug: 'bebidas' }).returning('id');
    await trx('produtos').insert(BEVERAGE_IMAGES.map(({ nome }) => ({
      categoria_id: beverages.id, nome, tipo: 'BEBIDA', ativo: false, disponivel_hoje: false,
    })));
  });
} finally { await db.destroy(); }
