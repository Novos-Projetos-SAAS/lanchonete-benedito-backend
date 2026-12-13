import { TabRepository } from '../repositories/tabRepository.js';
import { auditService } from './auditService.js';
import { AppError } from '../utils/AppError.js';
import { decimalToCents } from '../utils/money.js';
import { createOnce } from './orderAttempt.js';
import { sha256 } from '../utils/crypto.js';

export function assertMutableTab(tab, version) {
  if (!tab) throw new AppError('Comanda nao encontrada.', 404, 'TAB_NOT_FOUND');
  if (tab.versao !== version) throw new AppError('Comanda alterada. Atualize a tela.', 409, 'TAB_VERSION_CONFLICT');
  if (tab.status !== 'ABERTA') throw new AppError('A comanda nao esta aberta.', 409, 'TAB_NOT_OPEN');
}

export function assertEmptyTab(tab) {
  if (decimalToCents(tab.total) !== 0) throw new AppError('Comanda com consumo exige tratamento de pedidos e pagamentos.', 409, 'TAB_HAS_CONSUMPTION');
}

export class TabService {
  constructor({ repository = new TabRepository(), audit = auditService } = {}) {
    this.repository = repository;
    this.audit = audit;
  }

  async record(trx, context, resource, id, action, payload) {
    if (resource === 'comanda') {
      await this.repository.addHistory({ comanda_id: id, usuario_id: context.user.id, acao: action, dados: payload }, trx);
    }
    await this.audit.registrar({
      trx, usuarioId: context.user.id, recursoTipo: resource, recursoId: id,
      acao: `${resource.toUpperCase()}.${action}`, descricao: `${resource}: ${action}`,
      metodo: context.method, endpoint: context.endpoint, requestId: context.requestId, payload,
    });
  }

  listTables(filters, includeTabTotal) { return this.repository.listTables(filters, includeTabTotal); }
  listTabs(filters) { return this.repository.listTabs(filters); }

  async detail(id) {
    const row = await this.repository.detail(id);
    if (!row) throw new AppError('Comanda nao encontrada.', 404, 'TAB_NOT_FOUND');
    return row;
  }

  async history(id, filters) {
    await this.detail(id);
    return this.repository.history(id, filters);
  }

  createTable(input, context) {
    return this.repository.database.transaction(async (trx) => {
      const row = await this.repository.insertTable(input, trx);
      await this.record(trx, context, 'mesa', row.id, 'CRIAR', { numero: row.numero, ativo: row.ativo });
      return row;
    });
  }

  updateTable(id, patch, context) {
    return this.repository.database.transaction(async (trx) => {
      const row = await this.repository.table(id, trx, true);
      if (!row) throw new AppError('Mesa nao encontrada.', 404, 'TABLE_NOT_FOUND');
      if (patch.ativo === false || (patch.numero !== undefined && patch.numero !== row.numero)) {
        if (await this.repository.activeOnTable(id, trx)) throw new AppError('Mesa possui comanda ativa.', 409, 'TABLE_OCCUPIED');
      }
      const updated = await this.repository.updateTable(id, patch, trx);
      await this.record(trx, context, 'mesa', id, 'EDITAR', { antes: { numero: row.numero, nome: row.nome, ativo: row.ativo }, depois: patch });
      return updated;
    });
  }

  async requireFreeTable(id, trx) {
    const row = await this.repository.table(id, trx, true);
    if (!row) throw new AppError('Mesa nao encontrada.', 404, 'TABLE_NOT_FOUND');
    if (!row.ativo) throw new AppError('Mesa inativa.', 409, 'TABLE_INACTIVE');
    if (await this.repository.activeOnTable(id, trx)) throw new AppError('Mesa possui comanda ativa.', 409, 'TABLE_OCCUPIED');
  }

  async open(input, context) {
    const { chave, ...data } = input;
    const normalized = { mesa_id: data.mesa_id ?? null, cliente_nome: data.cliente_nome ?? null };
    if (!normalized.mesa_id && !normalized.cliente_nome) throw new AppError('Informe a mesa ou o cliente.', 422, 'TAB_IDENTIFICATION_REQUIRED');
    // Espaco de chaves separado dos pedidos. Repeticao da mesma tentativa por ate 24 horas.
    const identity = {
      chave: `comandas/${context.user.id}/${sha256(chave)}`,
      endpoint: '/api/v1/admin/comandas',
      expira_em: new Date(Date.now() + 24 * 60 * 60 * 1000),
    };
    const result = await this.repository.database.transaction((trx) => createOnce(trx, identity, normalized, async () => {
      if (normalized.mesa_id) await this.requireFreeTable(normalized.mesa_id, trx);
      const row = await this.repository.insertTab({ ...normalized, aberto_por_usuario_id: context.user.id }, trx);
      await this.record(trx, context, 'comanda', row.id, 'ABRIR', { mesa_id: row.mesa_id });
      return { pedido_id: null, comanda_id: row.id };
    }));
    return this.detail(result.comanda_id);
  }

  transfer(id, input, context) {
    return this.repository.database.transaction(async (trx) => {
      // Ordem: comanda existente -> mesa de destino. Abertura/edicao bloqueiam apenas mesa.
      const row = await this.repository.tab(id, trx, true);
      assertMutableTab(row, input.versao);
      if (input.mesa_id === null && !row.cliente_nome) throw new AppError('Comanda sem mesa exige nome do cliente.', 422, 'TAB_IDENTIFICATION_REQUIRED');
      if ((row.mesa_id == null ? null : String(row.mesa_id)) === input.mesa_id) return this.repository.detail(id, trx);
      if (input.mesa_id != null) await this.requireFreeTable(input.mesa_id, trx);
      const updated = await this.repository.updateTab(row, { mesa_id: input.mesa_id }, trx);
      if (!updated) throw new AppError('Comanda alterada.', 409, 'TAB_VERSION_CONFLICT');
      await this.record(trx, context, 'comanda', id, 'TRANSFERIR', { mesa_anterior_id: row.mesa_id, mesa_id: input.mesa_id });
      return this.repository.detail(id, trx);
    });
  }

  cancel(id, input, context) {
    return this.repository.database.transaction(async (trx) => {
      const row = await this.repository.tab(id, trx, true);
      assertMutableTab(row, input.versao);
      assertEmptyTab(row);
      if (await this.repository.hasActiveOrders(id, trx)) throw new AppError('Comanda possui pedidos ativos.', 409, 'TAB_HAS_ORDERS');
      const updated = await this.repository.updateTab(row, {
        status: 'CANCELADA', motivo_cancelamento: input.motivo,
        fechado_por_usuario_id: context.user.id, fechado_em: trx.fn.now(),
      }, trx);
      if (!updated) throw new AppError('Comanda alterada.', 409, 'TAB_VERSION_CONFLICT');
      await this.record(trx, context, 'comanda', id, 'CANCELAR', { motivo: input.motivo, mesa_id: row.mesa_id });
      return this.repository.detail(id, trx);
    });
  }
}

export const tabService = new TabService();
