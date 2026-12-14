import { tabReceiptLines, thermalPdf } from '../services/thermalReceiptService.js';
import { tabPaymentService } from '../services/tabPaymentService.js';
import { printingService } from '../services/printingService.js';
import { domainEvents } from '../realtime/domainEvents.js';
import { requestAuditContext, success } from './helpers.js';

const signal = () => domainEvents.emit('atendimento_atualizado', {});
export const tabPaymentController = {
  async request(req, res) { const data = await tabPaymentService.request(req.params.id, req.body, requestAuditContext(req)); signal(); return success(res, data); },
  async reopen(req, res) { const data = await tabPaymentService.reopen(req.params.id, req.body, requestAuditContext(req)); signal(); return success(res, data); },
  async close(req, res) { const data = await tabPaymentService.close(req.params.id, req.body, requestAuditContext(req)); signal(); return success(res, data); },
  async refund(req, res) { const data = await tabPaymentService.refund(req.params.id, req.body, requestAuditContext(req)); signal(); return success(res, data); },
  async thermalPdf(req, res) { const pdf = await thermalPdf(tabReceiptLines(await tabPaymentService.statement(req.params.id)), req.query.largura); return res.set('Cache-Control', 'no-store').type('application/pdf').attachment('comanda-' + req.params.id + '-' + req.query.largura + 'mm.pdf').send(pdf); },
  async statement(req, res) { return success(res, await tabPaymentService.statement(req.params.id)); },
  async printStatement(req, res) {
    const result = await printingService.requestTabStatement(req.params.id, req.body.chave, requestAuditContext(req));
    return success(res, result, result.idempotent_replay ? 200 : 201);
  },
  async methods(_req, res) { return success(res, await tabPaymentService.methods()); },
};
