import { tabService } from '../services/tabService.js';
import { domainEvents } from '../realtime/domainEvents.js';
import { hasPermission } from '../middlewares/auth.js';
import { paginated, requestAuditContext, success } from './helpers.js';

export const tabController = {
  async tables(req, res) {
    const includeTabTotal = hasPermission(req.user, 'comandas.listar');
    return paginated(res, await tabService.listTables(req.query, includeTabTotal), req.query.page, req.query.limit);
  },
  async createTable(req, res) { const data = await tabService.createTable(req.body, requestAuditContext(req)); domainEvents.emit('atendimento_atualizado', {}); return success(res, data, 201); },
  async updateTable(req, res) { const data = await tabService.updateTable(req.params.id, req.body, requestAuditContext(req)); domainEvents.emit('atendimento_atualizado', {}); return success(res, data); },
  async list(req, res) { return paginated(res, await tabService.listTabs(req.query), req.query.page, req.query.limit); },
  async detail(req, res) { return success(res, await tabService.detail(req.params.id)); },
  async open(req, res) { const data = await tabService.open(req.body, requestAuditContext(req)); domainEvents.emit('atendimento_atualizado', {}); return success(res, data, 201); },
  async transfer(req, res) { const data = await tabService.transfer(req.params.id, req.body, requestAuditContext(req)); domainEvents.emit('atendimento_atualizado', {}); return success(res, data); },
  async cancel(req, res) { const data = await tabService.cancel(req.params.id, req.body, requestAuditContext(req)); domainEvents.emit('atendimento_atualizado', {}); return success(res, data); },
  async history(req, res) { return paginated(res, await tabService.history(req.params.id, req.query), req.query.page, req.query.limit); },
};
