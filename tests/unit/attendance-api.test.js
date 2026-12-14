import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { randomUUID, randomBytes } from 'node:crypto';
import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { signValue } from '../../src/utils/crypto.js';
import { authService } from '../../src/services/authService.js';
import { tabPaymentService } from '../../src/services/tabPaymentService.js';
import { tabOrderService } from '../../src/services/tabOrderService.js';
import { tabService } from '../../src/services/tabService.js';
import { cashService } from '../../src/services/cashService.js';
import { printingService } from '../../src/services/printingService.js';
import { WAITER_PERMISSIONS } from '../../src/config/constants.js';
const originalSecret = env.JWT_SECRET;
beforeEach(() => { env.JWT_SECRET = randomBytes(48).toString('hex'); });
afterEach(() => { env.JWT_SECRET = originalSecret; vi.restoreAllMocks(); });
const root = '/api/v1/admin';
const user = permissions => ({ id: '1', nivel: 'atendente', permissoes: permissions });
const secure = req => {
  const token = signValue('qa-csrf', env.JWT_SECRET);
  return req.set('Origin', env.allowedOrigins[0]).set('Cookie', ['ls_access=fixture', 'ls_csrf=' + token]).set('x-csrf-token', token);
};
describe('rotas de atendimento e caixa', () => {
  it('protege a impressão do extrato e valida a chave antes de enfileirar', async () => {
    const auth = vi.spyOn(authService, 'authenticate').mockResolvedValue(user(['comandas.listar']));
    const print = vi.spyOn(printingService, 'requestTabStatement').mockResolvedValue({ id: '10', status: 'PENDENTE' });
    const path = root + '/comandas/2/extrato/impressao';
    const chave = randomUUID();

    expect((await secure(request(app).post(path)).send({ chave })).status).toBe(403);
    auth.mockResolvedValue(user(['comandas.listar', 'impressoes.solicitar']));
    expect((await request(app).post(path).send({ chave })).status).toBe(403);
    expect((await secure(request(app).post(path)).send({ chave: 'inválida' })).status).toBe(422);
    expect(print).not.toHaveBeenCalled();

    const response = await secure(request(app).post(path)).send({ chave });
    expect(response.status).toBe(201);
    expect(response.body.data).toEqual({ id: '10', status: 'PENDENTE' });
    expect(print).toHaveBeenCalledWith('2', chave, expect.objectContaining({ user: expect.objectContaining({ id: '1' }) }));
  });
  it.each([
    { currentUser: user(['mesas.listar']), includeTabTotal: false },
    { currentUser: user(['mesas.listar', 'comandas.listar']), includeTabTotal: true },
    { currentUser: { ...user([]), nivel: 'admin' }, includeTabTotal: true },
  ])('condiciona o total da mesa à permissão de comandas ($includeTabTotal)', async ({ currentUser, includeTabTotal }) => {
    vi.spyOn(authService, 'authenticate').mockResolvedValue(currentUser);
    const list = vi.spyOn(tabService, 'listTables').mockResolvedValue({ items: [], total: 0 });

    const response = await request(app).get(root + '/mesas').set('Cookie', 'ls_access=fixture');

    expect(response.status).toBe(200);
    expect(list).toHaveBeenCalledWith(expect.any(Object), includeTabTotal);
  });
  it('protege a escolha de impressao da comanda com permissao, CSRF e booleano explicito', async () => {
    const auth = vi.spyOn(authService, 'authenticate').mockResolvedValue(user(['comandas.listar']));
    const print = vi.spyOn(printingService, 'chooseKitchenPrint').mockResolvedValue({ impressao_cozinha: 'DISPENSADA' });
    const path = root + '/comandas/1/pedidos/2/impressao-cozinha';
    expect((await secure(request(app).post(path)).send({ imprimir: true })).status).toBe(403);
    auth.mockResolvedValue({ ...user(WAITER_PERMISSIONS), nivel: 'garcom' });
    expect((await request(app).post(path).send({ imprimir: false })).status).toBe(403);
    expect((await secure(request(app).post(path)).send({ imprimir: 'false' })).status).toBe(422);
    expect(print).not.toHaveBeenCalled();
    expect((await secure(request(app).post(path)).send({ imprimir: false })).status).toBe(200);
    expect(print).toHaveBeenCalledWith('1', '2', false, expect.objectContaining({ user: expect.objectContaining({ nivel: 'garcom' }) }));
  });
  it('permite ao garcom confirmar entrega, sem avancar producao ou fechar a comanda', async () => {
    const auth = vi.spyOn(authService, 'authenticate').mockResolvedValue(user(['comandas.listar']));
    const change = vi.spyOn(tabOrderService, 'changeStatus').mockResolvedValue({ status: 'ENTREGUE' });
    const order = root + '/comandas/1/pedidos/2';
    const input = { versao: 1, versao_pedido: 2 };

    expect((await secure(request(app).post(order + '/entregar')).send(input)).status).toBe(403);
    auth.mockResolvedValue({ ...user(WAITER_PERMISSIONS), nivel: 'garcom' });
    expect((await request(app).post(order + '/entregar').send(input)).status).toBe(403);
    expect((await secure(request(app).post(order + '/status')).send({ ...input, status: 'EM_PREPARO' })).status).toBe(403);
    expect((await secure(request(app).post(root + '/comandas/1/solicitar-pagamento')).send({ versao: 1 })).status).toBe(403);
    expect((await secure(request(app).post(order + '/entregar')).send({ ...input, status: 'EM_PREPARO' })).status).toBe(422);
    expect(change).not.toHaveBeenCalled();

    expect((await secure(request(app).post(order + '/entregar')).send(input)).status).toBe(200);
    expect(change).toHaveBeenCalledWith('1', '2', { ...input, status: 'ENTREGUE' }, expect.objectContaining({ user: expect.objectContaining({ nivel: 'garcom' }) }));
  });

  it('exige duas permissoes e CSRF para estornar', async () => {
    const auth = vi.spyOn(authService, 'authenticate').mockResolvedValue(user(['comandas.fechar']));
    const refund = vi.spyOn(tabPaymentService, 'refund').mockResolvedValue({ total: '20.00' });
    const input = { chave: randomUUID(), versao: 1, motivo: 'QA', devolucao_confirmada: true };
    expect((await secure(request(app).post(root + '/comandas/1/estornar')).send(input)).status).toBe(403);
    auth.mockResolvedValue(user(['caixa.movimentar']));
    expect((await secure(request(app).post(root + '/comandas/1/estornar')).send(input)).status).toBe(403);
    auth.mockResolvedValue(user(['comandas.fechar', 'caixa.movimentar']));
    expect((await request(app).post(root + '/comandas/1/estornar').send(input)).status).toBe(403);
    expect((await secure(request(app).post(root + '/comandas/1/estornar')).send({ ...input, devolucao_confirmada: false })).status).toBe(422);
    expect(refund).not.toHaveBeenCalled();
    expect((await secure(request(app).post(root + '/comandas/1/estornar')).send(input)).status).toBe(200);
    expect(refund).toHaveBeenCalledTimes(1);
  });
  it('protege cancelamento parcial e relatorios financeiros por permissao', async () => {
    const auth = vi.spyOn(authService, 'authenticate').mockResolvedValue(user(['comandas.listar']));
    const cancel = vi.spyOn(tabOrderService, 'cancelItem').mockResolvedValue({});
    const consolidated = vi.spyOn(cashService, 'consolidated').mockResolvedValue({ movimentos: [], fechamentos: [] });
    const input = { versao: 1, versao_pedido: 1, item_id: '1', quantidade: 1, motivo: 'QA' };
    expect((await secure(request(app).post(root + '/comandas/1/pedidos/2/cancelar-item')).send(input)).status).toBe(403);
    expect((await request(app).get(root + '/caixa/relatorio-consolidado?data_inicio=2026-12-11&data_fim=2026-12-11')).status).toBe(403);
    expect(cancel).not.toHaveBeenCalled(); expect(consolidated).not.toHaveBeenCalled();
    auth.mockResolvedValue(user(['comandas.cancelar_pedido','caixa.listar']));
    expect((await secure(request(app).post(root + '/comandas/1/pedidos/2/cancelar-item')).send({ ...input, quantidade: 0 })).status).toBe(422);
    expect((await secure(request(app).post(root + '/comandas/1/pedidos/2/cancelar-item')).send(input)).status).toBe(200);
    expect((await request(app).get(root + '/caixa/relatorio-consolidado?data_inicio=2026-12-11&data_fim=2026-12-11')).status).toBe(200);
  });
});
