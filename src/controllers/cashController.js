import { cashReceiptLines, thermalPdf } from '../services/thermalReceiptService.js';
import { closingPdf, periodPdf } from '../services/cashPdfService.js';
import { cashService } from '../services/cashService.js';
import { paginated, requestAuditContext, success } from './helpers.js';

export const cashController = {
  async current(_req, res) { return success(res, await cashService.current()); },
  async list(req, res) { return paginated(res, await cashService.list(req.query), req.query.page, req.query.limit); },
  async detail(req, res) { return success(res, await cashService.detail(req.params.id)); },
  async movements(req, res) { return paginated(res, await cashService.movements(req.params.id, req.query), req.query.page, req.query.limit); },
  async consolidated(req, res) { return success(res, await cashService.consolidated(req.query)); },
  async thermalPdf(req, res) { const pdf = await thermalPdf(cashReceiptLines(await cashService.closedReport(req.params.id)), req.query.largura); return res.set('Cache-Control', 'no-store').type('application/pdf').attachment('caixa-' + req.params.id + '-' + req.query.largura + 'mm.pdf').send(pdf); },
  async closingPdf(req, res) { const pdf = await closingPdf(await cashService.closedReport(req.params.id)); return res.set('Cache-Control', 'no-store').type('application/pdf').attachment('fechamento-caixa-' + req.params.id + '.pdf').send(pdf); },
  async periodPdf(req, res) { const pdf = await periodPdf(await cashService.consolidated(req.query), req.query); return res.set('Cache-Control', 'no-store').type('application/pdf').attachment('recebimentos-' + req.query.data_inicio + '-' + req.query.data_fim + '.pdf').send(pdf); },
  async report(req, res) { return success(res, await cashService.report(req.query)); },
  async open(req, res) { return success(res, await cashService.open(req.body, requestAuditContext(req)), 201); },
  async move(req, res) { return success(res, await cashService.move(req.params.id, req.body, requestAuditContext(req))); },
  async close(req, res) { return success(res, await cashService.close(req.params.id, req.body, requestAuditContext(req))); },
};
