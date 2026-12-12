import { describe, expect, it, vi } from 'vitest';
import { BASELINE_MIGRATIONS } from '../../src/database/migrationGuard.js';
import { runVersionedSeeds } from '../../src/database/seeds/runSeeds.js';
import { loadSeedDescriptors } from '../../src/database/seeds/seedManifest.js';

describe('seeds da base Castro Pires', () => {
  it('versiona somente os domínios necessários para iniciar a operação', async () => {
    const descriptors = await loadSeedDescriptors();
    expect(descriptors.map(({ file }) => file)).toEqual([
      '001_acessos_permissoes.js',
      '002_pagamentos.js',
      '003_configuracoes_loja.js',
      '004_catalogo_relatorios.js',
      '005_admin_inicial.js',
      '006_imagens_cardapio_castro_pires.js',
      '007_imagens_bebidas_castro_pires.js',
      '007_atendimento_permissoes.js',
      '008_comandas_pedidos_permissoes.js',
      '009_comandas_producao_permissoes.js',
      '010_comandas_financeiro_permissoes.js',
      '011_caixa_permissoes.js',
      '012_garcom.js',
    ]);
  });

  it('bloqueia histórico de outra base antes de aplicar qualquer seed', async () => {
    const orderBy = vi.fn().mockResolvedValue([{ nome_arquivo: '001_niveis_acesso.js' }]);
    const db = Object.assign(vi.fn((table) => {
      if (table === 'knex_migrations') return {
        orderBy: () => ({ pluck: async () => BASELINE_MIGRATIONS }),
      };
      return { select: () => ({ orderBy }) };
    }), {
      schema: { hasTable: async () => true },
      transaction: vi.fn(),
    });
    const importer = vi.fn();

    await expect(runVersionedSeeds({ db, importer })).rejects.toMatchObject({ code: 'SEED_HISTORY_UNKNOWN' });
    expect(db).toHaveBeenCalledWith('controle_seeds');
    expect(orderBy).toHaveBeenCalledWith('id');
    expect(db.transaction).not.toHaveBeenCalled();
    expect(importer).not.toHaveBeenCalled();
  });
});
