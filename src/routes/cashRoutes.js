import { Router } from 'express';
import { cashController } from '../controllers/cashController.js';
import { asyncHandler } from '../controllers/helpers.js';
import { requirePermission } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema } from '../validators/schemas.js';
import { cashOpenSchema, cashMoveSchema, cashCloseSchema, cashListSchema, cashMovementListSchema, cashReportSchema } from '../validators/cashSchemas.js';

export const cashRoutes = Router();
const params = validate(idParamsSchema, 'params');
const read = requirePermission('caixa.listar');
cashRoutes.get('/caixa/atual', read, asyncHandler(cashController.current));
cashRoutes.get('/caixa/relatorio', read, validate(cashReportSchema, 'query'), asyncHandler(cashController.report));
cashRoutes.get('/caixa', read, validate(cashListSchema, 'query'), asyncHandler(cashController.list));
cashRoutes.post('/caixa', requirePermission('caixa.abrir'), validate(cashOpenSchema), asyncHandler(cashController.open));
cashRoutes.get('/caixa/:id', read, params, asyncHandler(cashController.detail));
cashRoutes.get('/caixa/:id/movimentos', read, params, validate(cashMovementListSchema, 'query'), asyncHandler(cashController.movements));
cashRoutes.post('/caixa/:id/movimentos', requirePermission('caixa.movimentar'), params, validate(cashMoveSchema), asyncHandler(cashController.move));
cashRoutes.post('/caixa/:id/fechar', requirePermission('caixa.fechar'), params, validate(cashCloseSchema), asyncHandler(cashController.close));
