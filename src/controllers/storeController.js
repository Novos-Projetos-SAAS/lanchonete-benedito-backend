
import { storeService } from '../services/storeService.js';
import { requestAuditContext, success } from './helpers.js';

import { invalidateStore, publicStoreStatus } from '../services/storeEconomy.js';

function storeUpdated(res, result) {
    invalidateStore();
    return success(res, result);
}

export const storeController = {

    async publicStatus(_req, res) {
        const status = await publicStoreStatus();
        return success(res, status);
    },


    async config(_req, res) {
        return success(
            res,
            await storeService.repository.config(),
        );
    },

    async updateConfig(req, res) {
        return storeUpdated(
            res,
            await storeService.updateConfig(
                req.body,
                requestAuditContext(req),
            ),
        );
    },

    async updateStatus(req, res) {
        const context = requestAuditContext(req);

        // Novo contrato: modo explícito de funcionamento.
        if (req.body.modo_operacao !== undefined) {
            return storeUpdated(
                res,
                await storeService.updateOperationMode(
                    req.body.modo_operacao,
                    context,
                ),
            );
        }

        // Contrato antigo:
        // true = automático
        // false = fechado manualmente
        return storeUpdated(
            res,
            await storeService.updateStatus(
                req.body.aceitar_pedidos,
                context,
            ),
        );
    },

    async schedules(_req, res) {
        return success(
            res,
            await storeService.repository.schedules(),
        );
    },

    async replaceSchedules(req, res) {
        return storeUpdated(
            res,
            await storeService.replaceSchedules(
                req.body.horarios,
                requestAuditContext(req),
            ),
        );
    },
};
