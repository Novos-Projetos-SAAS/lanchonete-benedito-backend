import { afterEach, describe, expect, it, vi } from 'vitest';
import { kitchenPrintState } from '../../src/printing/kitchenPrintState.js';
import { OrderReleaseService } from '../../src/services/orderReleaseService.js';
import { PrintingService } from '../../src/services/printingService.js';
import { tabService } from '../../src/services/tabService.js';

const context = { user: { id: '1' } };
const order = { id: '3', comanda_id: '2', status: 'PENDENTE', itens: [] };
afterEach(() => vi.restoreAllMocks());

function fixture(destination = 'ANDROID_BLUETOOTH') {
  const stored = { ...order };
  let job;
  const queue = vi.fn((data) => ({ returning: async () => {
    job = { id: '4', ...data };
    return [job];
  } }));
  const trx = vi.fn((table) => {
    if (table === 'impressoes') return { where: () => ({ first: async () => job }), insert: queue };
    if (table === 'configuracoes_loja') return { first: async () => ({ metodo_impressao: destination }) };
    if (table === 'comandas as c') return { leftJoin: () => ({ where: () => ({ first: async () => ({ mesa_numero: '7' }) }) }) };
    if (table === 'pedidos') return { where: () => ({ update: async (patch) => Object.assign(stored, patch) }) };
    throw new Error(`Tabela inesperada: ${table}`);
  });
  trx.fn = { now: () => new Date() };
  const orders = { detail: vi.fn(async () => ({ ...stored })) };
  const audit = vi.spyOn(tabService, 'record').mockResolvedValue();
  const service = new PrintingService(() => ({ transaction: (fn) => fn(trx) }), orders);
  return { service, queue, trx, orders, audit };
}

describe('impressao opcional do consumo local', () => {
  it('libera o pedido para a cozinha sem enfileirar impressao automatica', async () => {
    const event = vi.fn(() => ({ onConflict: () => ({ ignore: async () => {} }) }));
    const trx = vi.fn((table) => {
      if (table !== 'eventos_outbox') throw new Error(`Tabela inesperada: ${table}`);
      return { insert: event };
    });
    const service = new OrderReleaseService({ orders: { detail: async () => order } });
    await service.release(trx, order, null, { metodo_impressao: 'ANDROID_BLUETOOTH', imprimir_automaticamente: true, imprimir_pedidos_painel: true });
    expect(event).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'atendimento_atualizado' }));
    expect(trx).toHaveBeenCalledTimes(1);
  });

  it('cria uma comanda termica por pedido mesmo com retentativa de outro operador', async () => {
    const { service, queue, orders, trx, audit } = fixture();
    expect(await service.chooseKitchenPrint('2', '3', true, context)).toEqual({ impressao_cozinha: 'NA_FILA' });
    expect(await service.chooseKitchenPrint('2', '3', true, { user: { id: '5' } })).toEqual({ impressao_cozinha: 'NA_FILA', idempotent_replay: true });
    expect(queue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      tipo: 'COMANDA', origem: 'MANUAL', destino: 'ANDROID_BLUETOOTH', dedup_key: 'pedido:3:comanda',
      payload_snapshot: expect.objectContaining({ mesa_numero_lancamento: '7' }),
    }));
    expect(orders.detail).toHaveBeenCalledWith('3', trx, true);
    expect(audit).toHaveBeenCalledTimes(1);
    await expect(service.chooseKitchenPrint('2', '3', false, context)).rejects.toMatchObject({ code: 'KITCHEN_PRINT_ALREADY_DECIDED' });
  });

  it('preserva a dispensa, autoriza retentativa e impede imprimir em outra comanda', async () => {
    const { service, queue, audit } = fixture('DESABILITADA');
    await expect(service.chooseKitchenPrint('5', '3', true, context)).rejects.toMatchObject({ code: 'TAB_ORDER_NOT_FOUND' });
    await expect(service.chooseKitchenPrint('2', '3', true, context)).rejects.toMatchObject({ code: 'KITCHEN_PRINTER_UNAVAILABLE' });
    expect(await service.chooseKitchenPrint('2', '3', false, context)).toEqual({ impressao_cozinha: 'DISPENSADA' });
    expect(await service.chooseKitchenPrint('2', '3', false, context)).toEqual({ impressao_cozinha: 'DISPENSADA', idempotent_replay: true });
    await expect(service.chooseKitchenPrint('2', '3', true, context)).rejects.toMatchObject({ code: 'KITCHEN_PRINT_ALREADY_DECIDED' });
    expect(queue).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['PENDENTE', null, 'NA_FILA'],
    ['PENDENTE', 'FALHA_ANTES_ENVIO', 'ERRO_RETENTATIVA'],
    ['EM_PROCESSAMENTO', null, 'IMPRIMINDO'],
    ['CONCLUIDA', 'ENVIADO', 'IMPRESSO'],
    ['FALHOU', 'FALHA_ANTES_ENVIO', 'FALHOU'],
    ['RESULTADO_INDETERMINADO', 'RESULTADO_INDETERMINADO', 'SEM_CONFIRMACAO'],
  ])('mostra %s/%s como %s na cozinha', (status, resultado, expected) => {
    expect(kitchenPrintState(order, { status, resultado })).toBe(expected);
  });
});
