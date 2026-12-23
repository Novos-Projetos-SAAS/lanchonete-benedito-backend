import { BEVERAGE_IMAGES } from '../../src/database/seeds/versions/007_imagens_bebidas_castro_pires.js';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { attemptIdentity, createOnce, recoverAttempt } from '../../src/services/orderAttempt.js';
import { integrationEnabled as enabled, openIsolatedTestDatabase } from './isolatedDatabase.js';
import { EXPECTED_MIGRATIONS } from '../../src/database/testIntegrity.js';
import { seedFiles } from '../../src/database/seeds/seedManifest.js';
import { IMAGE_PRODUCTS } from '../../src/database/seeds/versions/006_imagens_cardapio_castro_pires.js';

let db;
beforeAll(async () => { if (enabled) db = await openIsolatedTestDatabase(); });
afterAll(async () => { await db?.destroy(); });

describe.skipIf(!enabled)('Castro Pires: instalação em banco de testes isolado', () => {
  it('aplica a cadeia de migrations e seeds da Castro Pires', async () => {
    const appliedMigrations = await db('knex_migrations').orderBy('id');
    const appliedSeeds = await db('controle_seeds').orderBy('id');
    expect(appliedMigrations.map(({ name }) => name)).toEqual(EXPECTED_MIGRATIONS);
    expect(appliedSeeds.map(({ nome_arquivo }) => nome_arquivo)).toEqual(seedFiles);
  });
  it('começa com a loja fechada e verifica o catalogo de imagens no CI', async () => {
    const tables = await db('information_schema.tables').where({ table_schema: 'public' }).pluck('table_name');
    expect(tables).toContain('tipos_pao');
    expect(tables).toContain('produto_tipos_pao');
    const store = await db('configuracoes_loja').where({ id: 1 }).first();
    expect(store).toMatchObject({ nome_fantasia: 'Castro Pires', aceitar_pedidos: false });
    if (process.env.GITHUB_ACTIONS === 'true') {
      const products = await db('produtos as p').join('categorias_produtos as c', 'c.id', 'p.categoria_id').select('p.nome', 'p.imagem_url', 'p.ativo', 'p.disponivel_hoje', 'c.slug');
      const images = [...IMAGE_PRODUCTS, ...BEVERAGE_IMAGES.map(image => ({ ...image, categoria: 'bebidas' }))];
      expect(products).toHaveLength(images.length);
      for (const image of images) {
        const item = products.find((p) => p.slug === image.categoria && p.nome === image.nome);
        expect(item).toMatchObject({ imagem_url: 'https://ci.example.invalid' + image.path, ativo: false, disponivel_hoje: false });
      }
      const { total } = await db('tipos_pao').count('* as total').first();
      expect(Number(total)).toBe(0);
    }
  });

  it('serializa envios concorrentes e impede criação após recuperação sem pedido', async () => {
    const key = `cp2.${Date.now()}.${randomUUID()}`;
    const identity = attemptIdentity(key);
    const closedKey = `cp2.${Date.now()}.${randomUUID()}`;
    const closed = attemptIdentity(closedKey);
    let calls = 0;
    const create = async () => {
      calls += 1;
      return { pedido_id: null, status: 'PENDENTE' };
    };
    const send = (attempt) => db.transaction((trx) => createOnce(trx, attempt, { itens: [] }, create));
    try {
      const results = await Promise.all([send(identity), send(identity)]);
      expect(results.filter((result) => result.idempotent_replay)).toHaveLength(1);
      expect(await recoverAttempt(db, closedKey)).toEqual({ estado: 'NAO_RECEBIDO' });
      await expect(send(closed)).rejects.toMatchObject({ code: 'IDEMPOTENCY_CLOSED' });
      expect(calls).toBe(1);
    } finally {
      await db('idempotencia_requisicoes').whereIn('chave', [identity.chave, closed.chave]).delete();
    }
  });
});
