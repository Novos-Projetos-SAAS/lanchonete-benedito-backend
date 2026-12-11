import { Router } from 'express';
import { tabController } from '../controllers/tabController.js';
import { asyncHandler } from '../controllers/helpers.js';
import { requirePermission } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema } from '../validators/schemas.js';
import { tableCreateSchema, tableListSchema, tableUpdateSchema, tabCancelSchema, tabHistorySchema, tabListSchema, tabOpenSchema, tabTransferSchema } from '../validators/tabSchemas.js';

// Montado exclusivamente apos autenticacao, origem e CSRF em adminRoutes.
export const tabRoutes = Router();
const permission = requirePermission;
const params = validate(idParamsSchema, 'params');

tabRoutes.get('/mesas', permission('mesas.listar'), validate(tableListSchema, 'query'), asyncHandler(tabController.tables));
tabRoutes.post('/mesas', permission('mesas.gerenciar'), validate(tableCreateSchema), asyncHandler(tabController.createTable));
tabRoutes.patch('/mesas/:id', permission('mesas.gerenciar'), params, validate(tableUpdateSchema), asyncHandler(tabController.updateTable));
tabRoutes.get('/comandas', permission('comandas.listar'), validate(tabListSchema, 'query'), asyncHandler(tabController.list));
tabRoutes.post('/comandas', permission('comandas.abrir'), validate(tabOpenSchema), asyncHandler(tabController.open));
tabRoutes.get('/comandas/:id', permission('comandas.listar'), params, asyncHandler(tabController.detail));
tabRoutes.get('/comandas/:id/historico', permission('comandas.listar'), params, validate(tabHistorySchema, 'query'), asyncHandler(tabController.history));
tabRoutes.post('/comandas/:id/transferir', permission('comandas.transferir'), params, validate(tabTransferSchema), asyncHandler(tabController.transfer));
tabRoutes.post('/comandas/:id/cancelar', permission('comandas.cancelar'), params, validate(tabCancelSchema), asyncHandler(tabController.cancel));
