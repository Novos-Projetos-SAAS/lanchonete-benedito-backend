import { tabOrderService } from '../services/tabOrderService.js';
import { printingService } from '../services/printingService.js';
import { paginated, requestAuditContext, success } from './helpers.js';

export const tabOrderController = {
  async kitchen(req, res) { return paginated(res, await tabOrderService.kitchen(req.query), req.query.page, req.query.limit); },
  async status(req, res) { return success(res, await tabOrderService.changeStatus(req.params.id, req.params.pedidoId, req.body, requestAuditContext(req))); },
  async deliver(req, res) {
    return success(res, await tabOrderService.changeStatus(req.params.id, req.params.pedidoId, { ...req.body, status: 'ENTREGUE' }, requestAuditContext(req)));
  },
  async choosePrint(req, res) {
    return success(res, await printingService.chooseKitchenPrint(req.params.id, req.params.pedidoId, req.body.imprimir, requestAuditContext(req)));
  },
  async list(req, res) { return paginated(res, await tabOrderService.list(req.params.id, req.query), req.query.page, req.query.limit); },
  async detail(req, res) { return success(res, await tabOrderService.detail(req.params.id, req.params.pedidoId)); },
  async create(req, res) {
    const data = await tabOrderService.create(req.params.id, req.body, requestAuditContext(req));
    return success(res, data, data.idempotent_replay ? 200 : 201);
  },
  async cancelItem(req, res) { return success(res, await tabOrderService.cancelItem(req.params.id, req.params.pedidoId, req.body, requestAuditContext(req))); },
  async cancel(req, res) { return success(res, await tabOrderService.cancel(req.params.id, req.params.pedidoId, req.body, requestAuditContext(req))); },
};
