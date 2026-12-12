import { describe, expect, it } from 'vitest';
import { BASELINE_MIGRATIONS as migrationNames } from '../../src/database/migrationGuard.js';
import { BEVERAGE_IMAGES_SEED, seedFiles } from '../../src/database/seeds/seedManifest.js';
import {
    MIGRATION_CHECKSUM_UNVERIFIABLE,
    assertExactAuthorization,
    assertSnapshotUnchanged,
    classifyTestDatabase,
    expectedTablesForMigrationCount,
    inspectMigrationHistory,
    inspectSchemaFeatures,
    inspectSeedHistory,
    validateLocalMigrationNames,
} from '../../src/database/testIntegrity.js';

const migrationRows = (count) => migrationNames.slice(0, count).map((name, index) => ({ id: index + 1, name }));
const descriptors = seedFiles.map((file, index) => ({
  file,
  checksum: String(index + 1).padStart(64, '0'),
}));
const seedRows = (count) => descriptors.slice(0, count).map((descriptor, index) => ({
    id: index + 1,
    nome_arquivo: descriptor.file,
    checksum_sha256: descriptor.checksum,
}));
const lock = { rows: '1', locked: '0' };

describe('integridade offline de TEST', () => {
  it.each(Array.from({ length: migrationNames.length + 1 }, (_, index) => index))('aceita %i migrations quando formam prefixo exato', (count) => {
    const result = inspectMigrationHistory(migrationRows(count), migrationNames, { lock: count ? lock : null });
    expect(result.applied).toBe(count);
    expect(result.pending).toEqual(migrationNames.slice(count));
    expect(result.checksum_status).toBe(MIGRATION_CHECKSUM_UNVERIFIABLE);
  });

    it('ordena migrations numericamente e bloqueia lacuna, duplicata, ordem e arquivo extra', () => {
        expect(validateLocalMigrationNames([...migrationNames].reverse())).toEqual(migrationNames);
        const gap = migrationRows(4).filter((row) => !row.name.startsWith('003_'));
        expect(() => inspectMigrationHistory(gap, migrationNames, { lock })).toThrow(expect.objectContaining({ code: 'MIGRATION_HISTORY_NOT_PREFIX' }));
        expect(() => inspectMigrationHistory([...migrationRows(2), migrationRows(2)[1]], migrationNames, { lock })).toThrow(expect.objectContaining({ code: 'MIGRATION_HISTORY_DUPLICATE' }));
        expect(() => inspectMigrationHistory([migrationRows(2)[1], migrationRows(2)[0]], migrationNames, { lock })).toThrow(expect.objectContaining({ code: 'MIGRATION_HISTORY_NOT_PREFIX' }));
        expect(() => inspectMigrationHistory([...migrationRows(2), { name: '999_desconhecida.js' }], migrationNames, { lock })).toThrow(expect.objectContaining({ code: 'MIGRATION_HISTORY_UNKNOWN' }));
    });

    it('bloqueia lock ativo e distingue checksum verificavel do nao verificavel', () => {
        expect(() => inspectMigrationHistory(migrationRows(1), migrationNames, { lock: { rows: 1, locked: 1 } })).toThrow(expect.objectContaining({ code: 'MIGRATION_LOCK_UNSAFE' }));
        const rows = [{ ...migrationRows(1)[0], checksum_sha256: 'hash-confiavel' }];
        expect(inspectMigrationHistory(rows, migrationNames, { lock, trustedChecksums: { [rows[0].name]: 'hash-confiavel' } }).checksum_status).toBe('CHECKSUM_MIGRATION_VERIFICADO');
        expect(() => inspectMigrationHistory(rows, migrationNames, { lock, trustedChecksums: { [rows[0].name]: 'outro' } })).toThrow(expect.objectContaining({ code: 'MIGRATION_CHECKSUM_MISMATCH' }));
    });

  it.each(Array.from({ length: seedFiles.length + 1 }, (_, index) => index))('aceita %i seeds somente como prefixo com checksum', (count) => {
    const result = inspectSeedHistory(seedRows(count), descriptors);
    expect(result.applied).toBe(count);
    expect(result.pending).toEqual(descriptors.slice(count).map((item) => item.file));
  });

  it('preserva a seed de bebidas da main e a ordem de atendimento da homologacao', () => {
    const main = inspectSeedHistory(seedRows(7), descriptors);
    expect(main.pending[0]).toBe('007_atendimento_permissoes.js');
    const all = seedRows(seedFiles.length);
    const history = all.filter((row) => row.nome_arquivo !== BEVERAGE_IMAGES_SEED);
    const beverages = all.find((row) => row.nome_arquivo === BEVERAGE_IMAGES_SEED);
    expect(inspectSeedHistory(history, descriptors).pending).toEqual([BEVERAGE_IMAGES_SEED]);
    expect(inspectSeedHistory([...history, beverages], descriptors).complete).toBe(true);
    expect(() => inspectSeedHistory([beverages, ...history], descriptors)).toThrow(expect.objectContaining({ code: 'SEED_HISTORY_NOT_PREFIX' }));
    expect(() => inspectSeedHistory([...history, { ...beverages, checksum_sha256: 'f'.repeat(64) }], descriptors))
      .toThrow(expect.objectContaining({ code: 'SEED_CHECKSUM_MISMATCH' }));
    const migrations = inspectMigrationHistory(migrationRows(11), migrationNames, { lock });
    expect(classifyTestDatabase({ tableNames: expectedTablesForMigrationCount(11), migrations, seeds: main }).state)
      .toBe('TEST_PREFIXO_ATUALIZAVEL');
  });

    it('bloqueia seed alterado, desconhecido, duplicado e fora de ordem', () => {
        expect(() => inspectSeedHistory([{ ...seedRows(1)[0], checksum_sha256: 'f'.repeat(64) }], descriptors)).toThrow(expect.objectContaining({ code: 'SEED_CHECKSUM_MISMATCH' }));
        expect(() => inspectSeedHistory([...seedRows(1), { nome_arquivo: '999_seed.js', checksum_sha256: 'a'.repeat(64) }], descriptors)).toThrow(expect.objectContaining({ code: 'SEED_HISTORY_UNKNOWN' }));
        expect(() => inspectSeedHistory([...seedRows(1), seedRows(1)[0]], descriptors)).toThrow(expect.objectContaining({ code: 'SEED_HISTORY_DUPLICATE' }));
        expect(() => inspectSeedHistory([seedRows(2)[1], seedRows(2)[0]], descriptors)).toThrow(expect.objectContaining({ code: 'SEED_HISTORY_NOT_PREFIX' }));
    });

  it.each([
    [0, 0, 'TEST_VAZIO'],
    [1, 0, 'TEST_PREFIXO_ATUALIZAVEL'],
    [6, 0, 'TEST_PREFIXO_ATUALIZAVEL'],
    [9, 0, 'TEST_PREFIXO_ATUALIZAVEL'],
    [10, 0, 'TEST_PREFIXO_ATUALIZAVEL'],
    [10, 4, 'TEST_PREFIXO_ATUALIZAVEL'],
    [10, 5, 'TEST_PREFIXO_ATUALIZAVEL'],
    [10, 6, 'TEST_INSEGURO'],
    [11, 5, 'TEST_PREFIXO_ATUALIZAVEL'],
    [11, 6, 'TEST_PREFIXO_ATUALIZAVEL'],
    [11, 7, 'TEST_INSEGURO'],
    [12, 6, 'TEST_PREFIXO_ATUALIZAVEL'],
    [12, 7, 'TEST_PREFIXO_ATUALIZAVEL'],
    [12, 8, 'TEST_INSEGURO'],
    [13, 7, 'TEST_PREFIXO_ATUALIZAVEL'],
    [13, 8, 'TEST_PREFIXO_ATUALIZAVEL'],
    [13, 9, 'TEST_INSEGURO'],
    [14, 8, 'TEST_PREFIXO_ATUALIZAVEL'],
    [14, 9, 'TEST_PREFIXO_ATUALIZAVEL'],
    [14, 10, 'TEST_INSEGURO'],
    [15, 9, 'TEST_PREFIXO_ATUALIZAVEL'],
    [15, 10, 'TEST_PREFIXO_ATUALIZAVEL'],
    [15, 11, 'TEST_INSEGURO'],
    [16, 10, 'TEST_PREFIXO_ATUALIZAVEL'],
    [16, 11, 'TEST_PREFIXO_ATUALIZAVEL'],
    [17, 10, 'TEST_PREFIXO_ATUALIZAVEL'],
    [17, 11, 'TEST_PREFIXO_ATUALIZAVEL'],
    [17, 12, 'TEST_INSEGURO'],
    [18, 11, 'TEST_PREFIXO_ATUALIZAVEL'],
    [18, 12, 'TEST_PREFIXO_ATUALIZAVEL'],
    [19, 12, 'TEST_PREFIXO_ATUALIZAVEL'],
    [20, 12, 'TEST_PREFIXO_ATUALIZAVEL'],
    [21, 12, 'TEST_PREFIXO_ATUALIZAVEL'],
  ])('classifica schema com %i migrations e %i seeds de base como %s', (migrationCount, seedCount, state) => {
    const migrations = inspectMigrationHistory(migrationRows(migrationCount), migrationNames, { lock: migrationCount ? lock : null });
    const seeds = inspectSeedHistory(seedRows(seedFiles.length).filter((row) => row.nome_arquivo !== BEVERAGE_IMAGES_SEED).slice(0, seedCount), descriptors);
    expect(classifyTestDatabase({ tableNames: expectedTablesForMigrationCount(migrationCount), migrations, seeds }).state).toBe(state);
  });

  it('bloqueia tabela desconhecida, tabela ausente e seed adiantado ao schema', () => {
    const migrations = inspectMigrationHistory(migrationRows(10), migrationNames, { lock });
    const seeds = inspectSeedHistory(seedRows(4), descriptors);
    expect(classifyTestDatabase({ tableNames: [...expectedTablesForMigrationCount(10), 'intrusa'], migrations, seeds })).toMatchObject({ state: 'TEST_INSEGURO', unknown: ['intrusa'] });
    expect(classifyTestDatabase({ tableNames: expectedTablesForMigrationCount(10).filter((name) => name !== 'convites_usuarios'), migrations, seeds })).toMatchObject({ state: 'TEST_INSEGURO', missing: ['convites_usuarios'] });
    const oldMigrations = inspectMigrationHistory(migrationRows(9), migrationNames, { lock });
    expect(classifyTestDatabase({ tableNames: expectedTablesForMigrationCount(9), migrations: oldMigrations, seeds })).toMatchObject({ state: 'TEST_INSEGURO', stage_mismatch: true });
    const beforeConfig = inspectMigrationHistory(migrationRows(9), migrationNames, { lock });
    const ahead = inspectSeedHistory(seedRows(5), descriptors);
    expect(classifyTestDatabase({ tableNames: expectedTablesForMigrationCount(9), migrations: beforeConfig, seeds: ahead })).toMatchObject({ state: 'TEST_INSEGURO', stage_mismatch: true });
  });

  it('exige tabelas financeiras somente na etapa de criação correspondente', () => {
    expect(expectedTablesForMigrationCount(7)).not.toContain('infinitepay_configuracoes');
    expect(expectedTablesForMigrationCount(8)).toEqual(expect.arrayContaining(['infinitepay_credenciais', 'infinitepay_configuracoes', 'infinitepay_tentativas', 'infinitepay_transacoes', 'infinitepay_confirmacoes']));
    expect(expectedTablesForMigrationCount(8)).not.toContain('infinitepay_inbox');
    expect(expectedTablesForMigrationCount(9)).toEqual(expect.arrayContaining(['infinitepay_inbox', 'eventos_outbox']));
    expect(expectedTablesForMigrationCount(9)).not.toContain('catalogo_relatorios');
    const migrations = inspectMigrationHistory(migrationRows(10), migrationNames, { lock });
    const seeds = inspectSeedHistory(seedRows(5), descriptors);
    expect(classifyTestDatabase({ tableNames: expectedTablesForMigrationCount(10).filter((name) => name !== 'infinitepay_confirmacoes'), migrations, seeds })).toMatchObject({ state: 'TEST_INSEGURO', missing: ['infinitepay_confirmacoes'] });
  });

  it('valida colunas e índices dos domínios e bloqueia alteração prematura', () => {
    const reports = {
      columns: ['codigo', 'filtros_config', 'colunas_config', 'limite_linhas', 'ativo'].map((column_name) => ({ table_name: 'catalogo_relatorios', column_name })),
      indexes: [{ indexname: 'catalogo_relatorios_codigo_unique' }],
    };
    const printing = {
      columns: [
        { table_name: 'configuracoes_loja', column_name: 'modo_operacao' },
        ...['tipo_pao_id', 'tipo_pao_nome_snapshot', 'acrescimo_pao_snapshot'].map((column_name) => ({ table_name: 'itens_pedido', column_name })),
        ...['installation_id', 'credencial_hash', 'status', 'turno_ativo'].map((column_name) => ({ table_name: 'dispositivos_impressao', column_name })),
        ...['codigo_hash', 'dispositivo_id', 'expira_em', 'usado_em'].map((column_name) => ({ table_name: 'pareamentos_impressao', column_name })),
        ...['dispositivo_id', 'destino', 'dedup_key', 'disponivel_em', 'envio_iniciado_em', 'enviado_em', 'resultado'].map((column_name) => ({ table_name: 'impressoes', column_name })),
        ...['metodo_impressao', 'imprimir_pedidos_painel'].map((column_name) => ({ table_name: 'configuracoes_loja', column_name })),
      ],
      indexes: [ { indexname: 'impressoes_destino_fila_idx' }, { indexname: 'impressoes_dedup_key_unique' }],
    };
    expect(inspectSchemaFeatures(printing, 6)).toEqual({ valid: true });
    expect(() => inspectSchemaFeatures(printing, 5)).toThrow(expect.objectContaining({ code: 'SCHEMA_FEATURE_MISMATCH' }));
    expect(() => inspectSchemaFeatures({ ...printing, columns: printing.columns.filter((item) => item.column_name !== 'dedup_key') }, 6)).toThrow(expect.objectContaining({ code: 'SCHEMA_FEATURE_MISMATCH' }));
    const processing = {
      columns: [
        ...printing.columns,
        ...['ativo', 'pix_habilitado', 'credito_habilitado', 'handle', 'credencial_id', 'backend_public_url', 'redirect_url', 'assured_installments', 'versao'].map((column_name) => ({ table_name: 'infinitepay_configuracoes', column_name })),
        ...['handle', 'api_key_ciphertext', 'key_version'].map((column_name) => ({ table_name: 'infinitepay_credenciais', column_name })),
        ...['fluxo_pagamento', 'liberado_operacionalmente_em', 'confirmacao_liberacao_id'].map((column_name) => ({ table_name: 'pedidos', column_name })),
        ...['pedido_id', 'order_nsu', 'estado', 'valor_centavos', 'metodos_permitidos', 'payload_json', 'payload_hash', 'credencial_id', 'handle_snapshot', 'checkout_url', 'valid_until', 'criacao_iniciada_em'].map((column_name) => ({ table_name: 'infinitepay_tentativas', column_name })),
        ...['pedido_id', 'tentativa_id', 'transaction_nsu', 'amount', 'paid_amount', 'capture_method', 'classificacao', 'provider_verified_at', 'evidence_json'].map((column_name) => ({ table_name: 'infinitepay_transacoes', column_name })),
        ...['transacao_id', 'pedido_id', 'tentativa_id', 'elegivel', 'verificado_em', 'consulta_json', 'evidencia_json', 'hash_evidencia'].map((column_name) => ({ table_name: 'infinitepay_confirmacoes', column_name })),
        ...['infinitepay_inbox', 'eventos_outbox'].flatMap((table_name) => ['estado', 'tentativas', 'disponivel_em', 'lease_ate', 'lease_token', 'ultimo_erro', 'criado_em', 'atualizado_em'].map((column_name) => ({ table_name, column_name }))),
        ...['tentativa_id', 'transaction_nsu', 'slug', 'origem', 'event_type', 'dedup_key', 'resultado_json'].map((column_name) => ({ table_name: 'infinitepay_inbox', column_name })),
        ...['pedido_id', 'tipo', 'event_id', 'payload'].map((column_name) => ({ table_name: 'eventos_outbox', column_name })),
      ],
      indexes: [...printing.indexes, ...[
        'pedidos_liberacao_operacional_idx', 'infinitepay_tentativas_pedido_id_unique', 'infinitepay_tentativas_order_nsu_unique',
        'infinitepay_transacoes_transaction_nsu_unique', 'infinitepay_confirmacoes_transacao_id_unique',
        'infinitepay_inbox_dedup_key_unique', 'infinitepay_inbox_fila_idx', 'eventos_outbox_event_id_unique', 'eventos_outbox_fila_idx',
      ].map((indexname) => ({ indexname }))],
    };
    expect(inspectSchemaFeatures(processing, 9)).toEqual({ valid: true });
    expect(() => inspectSchemaFeatures(processing, 8)).toThrow(expect.objectContaining({ code: 'SCHEMA_FEATURE_MISMATCH' }));
    expect(() => inspectSchemaFeatures(processing, 10)).toThrow(expect.objectContaining({ code: 'SCHEMA_FEATURE_MISMATCH' }));
    const completed = { columns: [...processing.columns, ...reports.columns], indexes: [...processing.indexes, ...reports.indexes] };
    expect(inspectSchemaFeatures(completed, 10)).toEqual({ valid: true });
    expect(() => inspectSchemaFeatures({ ...completed, columns: completed.columns.filter((item) => item.column_name !== 'hash_evidencia') }, 10)).toThrow(expect.objectContaining({ code: 'SCHEMA_FEATURE_MISMATCH' }));
    expect(() => inspectSchemaFeatures({ ...completed, indexes: completed.indexes.filter((item) => item.indexname !== 'infinitepay_transacoes_transaction_nsu_unique') }, 10)).toThrow(expect.objectContaining({ code: 'SCHEMA_FEATURE_MISMATCH' }));
  });

    it('exige autorizacao exata antes de qualquer escrita e detecta snapshot DEV alterado', () => {
        expect(assertExactAuthorization(['040_migration_40.js'], ['040_migration_40.js'], 'migration')).toBeUndefined();
        expect(() => assertExactAuthorization(['039.js', '040.js'], ['040.js'], 'migration')).toThrow(expect.objectContaining({ code: 'MIGRATION_AUTHORIZATION_MISMATCH' }));
        expect(assertSnapshotUnchanged({ fingerprint: 'abc' }, { fingerprint: 'abc' })).toBe(true);
        expect(() => assertSnapshotUnchanged({ fingerprint: 'abc' }, { fingerprint: 'def' })).toThrow(expect.objectContaining({ code: 'DEVELOPMENT_SNAPSHOT_CHANGED' }));
    });
});
