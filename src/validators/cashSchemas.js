import { z } from 'zod';
import { paginationSchema } from './schemas.js';
import { normalizeText } from '../utils/sanitize.js';

const money = z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/);
const version = z.number().int().min(1).max(2147483647);
const movementRevision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const reason = z.string().transform(normalizeText).pipe(z.string().min(1).max(500));
export const cashOpenSchema = z.object({ chave: z.uuidv4(), saldo_inicial: money }).strict();
export const cashMoveSchema = z.object({ chave: z.uuidv4(), versao: version, revisao_movimentos: movementRevision, tipo: z.enum(['SANGRIA','SUPRIMENTO']), valor: money, motivo: reason }).strict();
export const cashCloseSchema = z.object({ versao: version, revisao_movimentos: movementRevision, dinheiro_contado: money, dinheiro_esperado: z.string().regex(/^-?(0|[1-9]\d{0,9})\.\d{2}$/), motivo_diferenca: reason.optional() }).strict();
export const cashListSchema = paginationSchema.extend({ status: z.enum(['ABERTO','FECHADO']).optional() }).strict();
export const cashMovementListSchema = paginationSchema.strict();
export const cashReportSchema = z.object({ data_inicio: z.string().date(), data_fim: z.string().date() }).strict().refine(({ data_inicio, data_fim }) => {
  const days = (Date.parse(data_fim) - Date.parse(data_inicio)) / 86400000;
  return days >= 0 && days <= 365;
}, 'Informe um periodo de ate 366 dias.');
