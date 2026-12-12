import { z } from 'zod';
export const thermalQuerySchema = z.object({ largura: z.enum(['58','80']).default('80') }).strict();
