import { describe, expect, it } from 'vitest';
import { tabOpenSchema, tabTransferSchema, tabCancelSchema, tableCreateSchema, tableUpdateSchema } from '../../src/validators/tabSchemas.js';

const chave = 'd362fae7-65e4-4dd0-8423-afd74c6289b0';
describe('validacao de atendimento', () => {
  it('exige mesa ou nome, normaliza textos e rejeita campos financeiros', () => {
    expect(tabOpenSchema.parse({ mesa_id: '1', chave })).toMatchObject({ mesa_id: '1' });
    expect(tabOpenSchema.parse({ cliente_nome: '  Cliente  ', chave }).cliente_nome).toBe('Cliente');
    expect(tabOpenSchema.safeParse({ chave }).success).toBe(false);
    expect(tabOpenSchema.safeParse({ mesa_id: '1', chave, total: '99.00' }).success).toBe(false);
    expect(tabOpenSchema.safeParse({ mesa_id: '9223372036854775808', chave }).success).toBe(false);
  });
  it('exige versao e justificativa', () => {
    expect(tabTransferSchema.safeParse({ mesa_id: null, versao: 1 }).success).toBe(true);
    expect(tabTransferSchema.safeParse({ mesa_id: '1' }).success).toBe(false);
    expect(tabCancelSchema.safeParse({ motivo: ' ', versao: 1 }).success).toBe(false);
    expect(tableCreateSchema.safeParse({ numero: ' ' }).success).toBe(false);
    expect(tableUpdateSchema.safeParse({}).success).toBe(false);
  });
});
