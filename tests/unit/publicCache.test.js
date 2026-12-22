import express from 'express';
import request from 'supertest';
import { publicRoutes } from '../../src/routes/publicRoutes.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicCache } from '../../src/utils/publicCache.js';
import { CatalogService, catalogService } from '../../src/services/catalogService.js';
import { storeController } from '../../src/controllers/storeController.js';
import { storeService } from '../../src/services/storeService.js';

afterEach(() => vi.restoreAllMocks());

describe('cache público', () => {
  it('serve cinco clientes HTTP em dez rodadas com uma leitura de catálogo', async () => {
    const app = express();
    app.use('/api/v1', publicRoutes);
    const load = vi.spyOn(catalogService.repository, 'publicMenu').mockResolvedValue({
      categories: [{ id: 1 }], products: [{ id: 1, categoria_id: 1 }], additionals: [],
    });
    catalogService.menuCache.clear();
    try {
      for (let round = 0; round < 10; round++) {
        const results = await Promise.all(Array.from({ length: 5 }, () =>
          request(app).get('/api/v1/cardapio').expect(200)));
        for (const result of results) expect(result.body.data[0].produtos[0].id).toBe(1);
      }
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      catalogService.menuCache.clear();
    }
  });

  it('compartilha 500 leituras concorrentes de menu e produto até a expiração', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const bread = { produto_id: '2' };
    const extra = { produto_id: 2 };
    const product = { id: 2, categoria_id: '1' };
    const publicMenu = vi.fn().mockResolvedValue({
      categories: [{ id: 1 }, { id: 3 }], products: [product],
      breads: [bread], additionals: [extra],
    });
    const catalog = new CatalogService({ publicMenu });
    const results = await Promise.all(Array.from({ length: 500 }, (_, i) =>
      i % 2 ? catalog.publicProduct('2') : catalog.publicMenu()));
    expect(results[1]).toEqual({ ...product, tipos_pao: [bread], adicionais: [extra] });
    expect(results[0]).toEqual([{ id: 1, produtos: [results[1]] }]);
    now.mockReturnValue(14_999);
    await catalog.publicMenu();
    expect(publicMenu).toHaveBeenCalledTimes(1);
    now.mockReturnValue(15_000);
    await catalog.publicMenu();
    expect(publicMenu).toHaveBeenCalledTimes(2);
  });

  it('invalida menu e métodos apenas após confirmação da transação', async () => {
    const publicMenu = vi.fn().mockResolvedValue({ categories: [], products: [], additionals: [] });
    const catalog = new CatalogService({ publicMenu });
    const methods = vi.spyOn(catalog, 'loadPaymentMethods').mockResolvedValue([]);
    const read = () => Promise.all([catalog.publicMenu(), catalog.publicPaymentMethods()]);
    await read();
    const db = { transaction: vi.fn().mockRejectedValueOnce(new Error('rollback')).mockResolvedValueOnce(true) };
    await expect(catalog.write(db, vi.fn())).rejects.toThrow('rollback');
    await read();
    expect(publicMenu).toHaveBeenCalledTimes(1);
    expect(methods).toHaveBeenCalledTimes(1);
    await catalog.write(db, vi.fn());
    await read();
    expect(publicMenu).toHaveBeenCalledTimes(2);
    expect(methods).toHaveBeenCalledTimes(2);
  });

  it('descarta falhas e protege a entrada nova contra erro tardio', async () => {
    const cache = publicCache(5000);
    await expect(cache.read(() => { throw new Error('falha'); })).rejects.toThrow('falha');
    const pending = Promise.withResolvers();
    const old = cache.read(() => pending.promise);
    cache.clear();
    await expect(cache.read(() => 'novo')).resolves.toBe('novo');
    pending.reject(new Error('antigo'));
    await expect(old).rejects.toThrow('antigo');
    await expect(cache.read(() => 'outra leitura')).resolves.toBe('novo');
  });

  it('omite configuração privada sem mutar a origem e revalida após edição e TTL', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const source = { aberto: true, config: { privado: true } };
    const status = vi.spyOn(storeService, 'status').mockResolvedValueOnce(source).mockResolvedValue({ aberto: false });
    vi.spyOn(storeService, 'updateConfig').mockResolvedValue({});
    const res = { status: () => res, json: ({ data }) => data };
    const read = () => storeController.publicStatus({}, res);
    expect(await read()).toEqual({ aberto: true });
    expect(source.config).toEqual({ privado: true });
    expect(await read()).toEqual({ aberto: true });
    await storeController.updateConfig({ body: {} }, res);
    expect(await read()).toEqual({ aberto: false });
    expect(status).toHaveBeenCalledTimes(2);
    now.mockReturnValue(5000);
    await read();
    expect(status).toHaveBeenCalledTimes(3);
    vi.spyOn(storeService, 'updateOperationMode').mockResolvedValue({});
    await storeController.updateStatus({ body: { modo_operacao: 'AUTOMATICO' } }, res);
    await read();
    expect(status).toHaveBeenCalledTimes(4);
  });
});
