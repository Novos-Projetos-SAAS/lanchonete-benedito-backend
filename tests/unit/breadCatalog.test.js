import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from '../../src/services/catalogService.js';
import { breadSchema } from '../../src/validators/schemas.js';

describe('cadastro de pães', () => {
  it('normaliza o código e aceita acréscimo em centavos', () => {
    expect(breadSchema.parse({ codigo: ' frances ', nome: 'Francês', acrescimo: '1.50' }))
      .toEqual({ codigo: 'FRANCES', nome: 'Francês', acrescimo: '1.50' });
    expect(breadSchema.safeParse({ codigo: 'FRANCES', nome: 'Francês', acrescimo: '-1' }).success).toBe(false);
  });

  it('exige acréscimo ao cadastrar um pão ativo', async () => {
    const repository = { database: { transaction: vi.fn() } };
    const service = new CatalogService(repository);
    await expect(service.create('tipos-pao', { codigo: 'BRIOCHE', ativo: true }, {}))
      .rejects.toMatchObject({ code: 'BREAD_PRICE_REQUIRED' });
    expect(repository.database.transaction).not.toHaveBeenCalled();
  });

  it('valida o acréscimo atual ao ativar pão francês por PATCH', async () => {
    const repository = {
      database: { transaction: (run) => run({}) },
      find: vi.fn().mockResolvedValue({ codigo: 'FRANCES', ativo: false, acrescimo: '0.00' }),
      update: vi.fn(),
    };
    const service = new CatalogService(repository);
    await expect(service.update('tipos-pao', '1', { ativo: true }, {}))
      .rejects.toMatchObject({ code: 'FRENCH_BREAD_PRICE_REQUIRED' });
    expect(repository.update).not.toHaveBeenCalled();
  });
});
