import { describe, expect, it, vi } from 'vitest';
import { TabService, assertEmptyTab, assertMutableTab } from '../../src/services/tabService.js';

const context = { user: { id: '9' } };
const tab = { id: '1', mesa_id: '2', versao: 1, status: 'ABERTA', total: '0.00', cliente_nome: 'Cliente' };
function fixture(row = tab) {
  const trx = { fn: { now: () => 'now' } };
  const repository = {
    database: { transaction: (callback) => callback(trx) },
    tab: vi.fn().mockResolvedValue(row),
    table: vi.fn().mockResolvedValue({ id: '3', ativo: true }),
    activeOnTable: vi.fn().mockResolvedValue(undefined),
    updateTab: vi.fn().mockResolvedValue({ id: '1' }),
    hasActiveOrders: vi.fn().mockResolvedValue(false),
    detail: vi.fn().mockResolvedValue(tab),
    addHistory: vi.fn().mockResolvedValue(undefined),
  };
  const audit = { registrar: vi.fn().mockResolvedValue(undefined) };
  return { service: new TabService({ repository, audit }), repository, audit, trx };
}
describe('regras de comandas', () => {
  it('bloqueia versao antiga, estados terminais e consumo no cancelamento', () => {
    expect(() => assertMutableTab(tab, 2)).toThrow(expect.objectContaining({ code: 'TAB_VERSION_CONFLICT' }));
    expect(() => assertMutableTab({ ...tab, status: 'PAGA' }, 1)).toThrow(expect.objectContaining({ code: 'TAB_NOT_OPEN' }));
    expect(() => assertEmptyTab({ ...tab, total: '0.01' })).toThrow(expect.objectContaining({ code: 'TAB_HAS_CONSUMPTION' }));
  });
  it('transfere sob bloqueio e registra historico e auditoria', async () => {
    const { service, repository, audit, trx } = fixture();
    await service.transfer('1', { mesa_id: '3', versao: 1 }, context);
    expect(repository.tab).toHaveBeenCalledWith('1', trx, true);
    expect(repository.table).toHaveBeenCalledWith('3', trx, true);
    expect(repository.updateTab).toHaveBeenCalledWith(tab, { mesa_id: '3' }, trx);
    expect(repository.addHistory).toHaveBeenCalledOnce();
    expect(audit.registrar).toHaveBeenCalledOnce();
  });
  it('rejeita destino ocupado sem gravar alteracao', async () => {
    const { service, repository } = fixture();
    repository.activeOnTable.mockResolvedValue({ id: '4' });
    await expect(service.transfer('1', { mesa_id: '3', versao: 1 }, context)).rejects.toMatchObject({ code: 'TABLE_OCCUPIED' });
    expect(repository.updateTab).not.toHaveBeenCalled();
  });
  it('cancela apenas comanda vazia e registra operador', async () => {
    const { service, repository, trx } = fixture();
    await service.cancel('1', { motivo: 'Desistencia', versao: 1 }, context);
    expect(repository.updateTab).toHaveBeenCalledWith(tab, expect.objectContaining({ status: 'CANCELADA', fechado_por_usuario_id: '9', motivo_cancelamento: 'Desistencia' }), trx);
    const occupied = fixture({ ...tab, total: '1.00' });
    await expect(occupied.service.cancel('1', { motivo: 'Desistencia', versao: 1 }, context)).rejects.toMatchObject({ code: 'TAB_HAS_CONSUMPTION' });
    expect(occupied.repository.updateTab).not.toHaveBeenCalled();
  });
});
