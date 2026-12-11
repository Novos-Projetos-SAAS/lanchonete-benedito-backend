import { tabService } from '../services/tabService.js';
import { paginated, requestAuditContext, success } from './helpers.js';

export const tabController = {
  async tables(req, res) { return paginated(res, await tabService.listTables(req.query), req.query.page, req.query.limit); },
  async createTable(req, res) { return success(res, await tabService.createTable(req.body, requestAuditContext(req)), 201); },
  async updateTable(req, res) { return success(res, await tabService.updateTable(req.params.id, req.body, requestAuditContext(req))); },
  async list(req, res) { return paginated(res, await tabService.listTabs(req.query), req.query.page, req.query.limit); },
  async detail(req, res) { return success(res, await tabService.detail(req.params.id)); },
  async open(req, res) { return success(res, await tabService.open(req.body, requestAuditContext(req)), 201); },
  async transfer(req, res) { return success(res, await tabService.transfer(req.params.id, req.body, requestAuditContext(req))); },
  async cancel(req, res) { return success(res, await tabService.cancel(req.params.id, req.body, requestAuditContext(req))); },
  async history(req, res) { return paginated(res, await tabService.history(req.params.id, req.query), req.query.page, req.query.limit); },
};
