import { describe, expect, it, vi } from 'vitest';
import { assertCanMigrate, BASELINE_MIGRATIONS, ensureBaselineForSeeds } from '../../src/database/migrationGuard.js';

function database({ history, objects = [] } = {}) {
  const db = vi.fn(() => ({
    orderBy: () => ({ pluck: async () => history }),
  }));
  db.schema = { hasTable: async () => Boolean(history) };
  db.raw = vi.fn().mockResolvedValue({ rows: objects });
  return db;
}

describe('validação do banco da base inicial', () => {
  it('permite um banco novo ou com a base atual', async () => {
    await expect(assertCanMigrate(database())).resolves.toBeUndefined();
    const current = database({ history: BASELINE_MIGRATIONS });
    await expect(assertCanMigrate(current)).resolves.toBeUndefined();
    await expect(ensureBaselineForSeeds(current)).resolves.toBeUndefined();
    expect(current.raw).not.toHaveBeenCalled();
  });

  it('rejeita histórico antigo antes de aplicar migrations ou seeds', async () => {
    const legacy = database({ history: ['001_niveis_acesso.js'] });
    await expect(assertCanMigrate(legacy)).rejects.toThrow('histórico de migrations anterior');
    await expect(ensureBaselineForSeeds(legacy)).rejects.toThrow('histórico de migrations anterior');
    expect(legacy.raw).not.toHaveBeenCalled();
  });

  it('protege bancos com objetos e exige a base completa antes das seeds', async () => {
    await expect(assertCanMigrate(database({ objects: [{ objeto: 'public.produtos' }] })))
      .rejects.toThrow('public.produtos');
    await expect(ensureBaselineForSeeds(database({ history: BASELINE_MIGRATIONS.slice(0, -1) })))
      .rejects.toThrow('npm run db:migrate');
  });
});
