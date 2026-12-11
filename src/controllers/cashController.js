import { cashService } from '../services/cashService.js';
import { paginated, requestAuditContext, success } from './helpers.js';

export const cashController = {
  async current(_req, res) { return success(res, await cashService.current()); },
  async list(req, res) { return paginated(res, await cashService.list(req.query), req.query.page, req.query.limit); },
  async detail(req, res) { return success(res, await cashService.detail(req.params.id)); },
  async movements(req, res) { return paginated(res, await cashService.movements(req.params.id, req.query), req.query.page, req.query.limit); },
  async report(req, res) { return success(res, await cashService.report(req.query)); },
  async open(req, res) { return success(res, await cashService.open(req.body, requestAuditContext(req)), 201); },
  async move(req, res) { return success(res, await cashService.move(req.params.id, req.body, requestAuditContext(req))); },
  async close(req, res) { return success(res, await cashService.close(req.params.id, req.body, requestAuditContext(req))); },
};
