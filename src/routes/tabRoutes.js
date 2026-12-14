import { Router } from 'express';
import { tabPaymentController } from '../controllers/tabPaymentController.js';
import { tabRequestBillSchema, tabReopenSchema, tabCloseSchema, tabRefundSchema, tabPrintStatementSchema } from '../validators/tabSchemas.js';
import { tabOrderController } from '../controllers/tabOrderController.js';
import { tabOrderParamsSchema, tabOrderSchema, tabOrderCancelSchema, tabItemCancelSchema, tabKitchenSchema, tabProductionSchema, tabDeliverySchema, tabKitchenPrintSchema } from '../validators/tabSchemas.js';
import { tabController } from '../controllers/tabController.js';
import { asyncHandler } from '../controllers/helpers.js';
import { requirePermission } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { thermalQuerySchema } from '../validators/thermalSchemas.js';
import { idParamsSchema } from '../validators/schemas.js';
import { tableCreateSchema, tableListSchema, tableUpdateSchema, tabCancelSchema, tabHistorySchema, tabListSchema, tabOpenSchema, tabTransferSchema } from '../validators/tabSchemas.js';

// Montado exclusivamente apos autenticacao, origem e CSRF em adminRoutes.
export const tabRoutes = Router();
const permission = requirePermission;
const params = validate(idParamsSchema, 'params');

tabRoutes.get('/cozinha/comandas', permission('comandas.listar'), validate(tabKitchenSchema, 'query'), asyncHandler(tabOrderController.kitchen));
tabRoutes.post('/comandas/:id/pedidos/:pedidoId/status', permission('comandas.producao'), validate(tabOrderParamsSchema, 'params'), validate(tabProductionSchema), asyncHandler(tabOrderController.status));
tabRoutes.post('/comandas/:id/pedidos/:pedidoId/entregar', permission('comandas.entregar'), validate(tabOrderParamsSchema, 'params'), validate(tabDeliverySchema), asyncHandler(tabOrderController.deliver));
tabRoutes.post('/comandas/:id/pedidos/:pedidoId/impressao-cozinha', permission('comandas.lancar'), validate(tabOrderParamsSchema, 'params'), validate(tabKitchenPrintSchema), asyncHandler(tabOrderController.choosePrint));
tabRoutes.get('/mesas', permission('mesas.listar'), validate(tableListSchema, 'query'), asyncHandler(tabController.tables));
tabRoutes.post('/mesas', permission('mesas.gerenciar'), validate(tableCreateSchema), asyncHandler(tabController.createTable));
tabRoutes.patch('/mesas/:id', permission('mesas.gerenciar'), params, validate(tableUpdateSchema), asyncHandler(tabController.updateTable));
tabRoutes.get('/comandas', permission('comandas.listar'), validate(tabListSchema, 'query'), asyncHandler(tabController.list));
tabRoutes.post('/comandas', permission('comandas.abrir'), validate(tabOpenSchema), asyncHandler(tabController.open));
tabRoutes.get('/comandas/:id', permission('comandas.listar'), params, asyncHandler(tabController.detail));
tabRoutes.get('/comandas/:id/historico', permission('comandas.listar'), params, validate(tabHistorySchema, 'query'), asyncHandler(tabController.history));
tabRoutes.post('/comandas/:id/transferir', permission('comandas.transferir'), params, validate(tabTransferSchema), asyncHandler(tabController.transfer));
tabRoutes.post('/comandas/:id/cancelar', permission('comandas.cancelar'), params, validate(tabCancelSchema), asyncHandler(tabController.cancel));

tabRoutes.get('/comandas/:id/pedidos', permission('comandas.listar'), params, validate(tabHistorySchema, 'query'), asyncHandler(tabOrderController.list));
tabRoutes.get('/comandas/:id/pedidos/:pedidoId', permission('comandas.listar'), validate(tabOrderParamsSchema, 'params'), asyncHandler(tabOrderController.detail));
tabRoutes.post('/comandas/:id/pedidos', permission('comandas.lancar'), params, validate(tabOrderSchema), asyncHandler(tabOrderController.create));
tabRoutes.post('/comandas/:id/pedidos/:pedidoId/cancelar-item', permission('comandas.cancelar_pedido'), validate(tabOrderParamsSchema, 'params'), validate(tabItemCancelSchema), asyncHandler(tabOrderController.cancelItem));
tabRoutes.post('/comandas/:id/pedidos/:pedidoId/cancelar', permission('comandas.cancelar_pedido'), validate(tabOrderParamsSchema, 'params'), validate(tabOrderCancelSchema), asyncHandler(tabOrderController.cancel));

tabRoutes.get('/comandas-metodos-pagamento', permission('comandas.fechar'), asyncHandler(tabPaymentController.methods));
tabRoutes.get('/comandas/:id/termico.pdf', permission('comandas.listar'), params, validate(thermalQuerySchema, 'query'), asyncHandler(tabPaymentController.thermalPdf));
tabRoutes.get('/comandas/:id/extrato', permission('comandas.listar'), params, asyncHandler(tabPaymentController.statement));
tabRoutes.post('/comandas/:id/extrato/impressao', permission('comandas.listar'), permission('impressoes.solicitar'),
  params, validate(tabPrintStatementSchema), asyncHandler(tabPaymentController.printStatement));
tabRoutes.post('/comandas/:id/solicitar-pagamento', permission('comandas.fechar'), params, validate(tabRequestBillSchema), asyncHandler(tabPaymentController.request));
tabRoutes.post('/comandas/:id/reabrir', permission('comandas.fechar'), params, validate(tabReopenSchema), asyncHandler(tabPaymentController.reopen));
tabRoutes.post('/comandas/:id/fechar', permission('comandas.fechar'), params, validate(tabCloseSchema), asyncHandler(tabPaymentController.close));

tabRoutes.post('/comandas/:id/estornar', permission('comandas.fechar'), permission('caixa.movimentar'), params, validate(tabRefundSchema), asyncHandler(tabPaymentController.refund));
