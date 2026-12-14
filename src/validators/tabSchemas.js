import { z } from 'zod';
import { idParamsSchema, orderItemSchema, paginationSchema } from './schemas.js';
import { normalizeText } from '../utils/sanitize.js';

const id = idParamsSchema.shape.id;
const text = (max) => z.string().transform(normalizeText).pipe(z.string().min(1).max(max));
const version = z.number().int().min(1).max(2147483647);
const page = paginationSchema.extend({ page: z.coerce.number().int().min(1).max(100000).default(1) });
export const tableCreateSchema = z.object({ numero: text(30), nome: text(100).nullable().optional(), ativo: z.boolean().optional() }).strict();
export const tableUpdateSchema = tableCreateSchema.partial().refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
const busca = z.string().trim().max(100).optional();
export const tableListSchema = page.extend({ situacao: z.enum(['LIVRE', 'OCUPADA', 'FECHANDO', 'INATIVA']).optional(), busca }).strict();
export const tabListSchema = page.extend({ status: z.enum(['ABERTA', 'AGUARDANDO_PAGAMENTO', 'PAGA', 'CANCELADA']).optional(), mesa_id: id.optional(), busca }).strict();
export const tabHistorySchema = page.strict();
export const tabOpenSchema = z.object({
  mesa_id: id.nullable().optional(),
  cliente_nome: text(120).nullable().optional(),
  chave: z.uuidv4(),
}).strict().refine((value) => value.mesa_id != null || Boolean(value.cliente_nome), 'Informe a mesa ou o nome do cliente.');
export const tabTransferSchema = z.object({ mesa_id: id.nullable(), versao: version }).strict();
export const tabCancelSchema = z.object({ motivo: text(500), versao: version }).strict();

export const tabOrderSchema = z.object({
  chave: z.uuidv4(),
  versao: version,
  observacoes: text(500).nullable().optional(),
  itens: z.array(orderItemSchema).min(1).max(30),
}).strict();
export const tabOrderParamsSchema = z.object({ id, pedidoId: id }).strict();
export const tabOrderCancelSchema = z.object({ versao: version, versao_pedido: version, motivo: text(500), cozinha_ciente: z.boolean().optional() }).strict();
export const tabKitchenSchema = page.extend({ status: z.enum(['PENDENTE', 'EM_PREPARO', 'PRONTO_PARA_RETIRADA']).optional() }).strict();
export const tabProductionSchema = z.object({ versao: version, versao_pedido: version, status: z.enum(['EM_PREPARO', 'PRONTO_PARA_RETIRADA', 'ENTREGUE']) }).strict();
export const tabDeliverySchema = tabProductionSchema.omit({ status: true });
export const tabKitchenPrintSchema = z.object({ imprimir: z.boolean() }).strict();

const paymentAmount = z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/);
export const tabRequestBillSchema = z.object({ versao: version }).strict();
export const tabReopenSchema = z.object({ versao: version, motivo: text(500) }).strict();
export const tabCloseSchema = z.object({
  chave: z.uuidv4(), versao: version,
  pagamentos: z.array(z.object({ metodo_pagamento_id: id, valor: paymentAmount, valor_entregue: paymentAmount.optional() }).strict()).min(1).max(20),
}).strict();

export const tabItemCancelSchema = z.object({ versao: version, versao_pedido: version, item_id: id, quantidade: z.number().int().min(1).max(50), motivo: text(500) }).strict();

export const tabRefundSchema = z.object({ chave: z.uuidv4(), versao: version, motivo: text(500), devolucao_confirmada: z.literal(true) }).strict();
export const tabPrintStatementSchema = z.object({ chave: z.uuidv4() }).strict();
