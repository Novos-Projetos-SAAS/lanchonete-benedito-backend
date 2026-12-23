import { matchesSeedChecksum } from './seeds/seedChecksum.js';
import { BASELINE_MIGRATIONS } from './migrationGuard.js';
import { BEVERAGE_IMAGES_SEED, seedFiles } from './seeds/seedManifest.js';

export const EXPECTED_MIGRATIONS = Object.freeze([
  ...BASELINE_MIGRATIONS,
  '023_replicar_lanches_tradicionais.js',
]);
export const EXPECTED_MIGRATION_TOTAL = EXPECTED_MIGRATIONS.length;
export const EXPECTED_SEED_TOTAL = seedFiles.length;
export const MIGRATION_CHECKSUM_UNVERIFIABLE = 'CHECKSUM_MIGRATION_NAO_VERIFICAVEL';

const CREATED_TABLES_BY_MIGRATION = Object.freeze({
  1: ['niveis_acesso', 'usuarios', 'permissoes', 'permissoes_usuarios', 'sessoes', 'logs', 'convites_usuarios'],
  2: ['configuracoes_loja', 'horarios_funcionamento'],
  3: ['categorias_produtos', 'produtos', 'adicionais', 'produto_adicionais', 'tipos_pao', 'produto_tipos_pao'],
  4: ['metodos_pagamento', 'pedidos', 'itens_pedido', 'itens_pedido_adicionais', 'historico_status_pedidos', 'idempotencia_requisicoes'],
  5: ['push_subscriptions', 'notificacoes', 'entregas_push'],
  6: ['impressoes', 'dispositivos_impressao', 'pareamentos_impressao'],
  7: ['controle_seeds'],
  8: ['infinitepay_credenciais', 'infinitepay_configuracoes', 'infinitepay_tentativas', 'infinitepay_transacoes', 'infinitepay_confirmacoes'],
  9: ['infinitepay_inbox', 'eventos_outbox'],
  10: ['catalogo_relatorios'],
  12: ['mesas', 'comandas', 'comandas_historico'],
  15: ['comandas_fechamentos', 'comandas_pagamentos'],
  16: ['caixas', 'caixa_movimentos'],
  18: ['comandas_estornos'],
});

const SCHEMA_COLUMNS = Object.freeze([
  { migration: 20, table: 'pedidos', column: 'impressao_cozinha_dispensada_em' },
  ...['segundo_sabor_id', 'segundo_sabor_nome_snapshot'].map((column) => ({ migration: 19, table: 'itens_pedido', column })),
  ...['comanda_id', 'chave', 'caixa_id', 'usuario_id', 'total', 'motivo', 'estornado_em'].map(column => ({ migration: 18, table: 'comandas_estornos', column })),
  { migration: 17, table: 'pedidos', column: 'comanda_lancamento_xid' },
  ...['status', 'saldo_inicial', 'dinheiro_esperado', 'dinheiro_contado', 'diferenca'].map((column) => ({ migration: 16, table: 'caixas', column })),
  ...['caixa_id', 'chave', 'tipo', 'origem', 'valor', 'metodo'].map((column) => ({ migration: 16, table: 'caixa_movimentos', column })),
  ...['chave', 'payload_hash', 'total', 'usuario_id', 'recebido_em'].map((column) => ({ migration: 15, table: 'comandas_fechamentos', column })),
  ...['comanda_id', 'metodo_pagamento_id', 'valor', 'valor_entregue', 'troco'].map((column) => ({ migration: 15, table: 'comandas_pagamentos', column })),
  { migration: 13, table: 'pedidos', column: 'comanda_id' },
  ...['numero', 'ativo'].map((column) => ({ migration: 12, table: 'mesas', column })),
  ...['mesa_id', 'status', 'versao', 'total', 'aberto_por_usuario_id', 'fechado_por_usuario_id', 'aberto_em', 'fechado_em', 'motivo_cancelamento'].map((column) => ({ migration: 12, table: 'comandas', column })),
  ...['comanda_id', 'usuario_id', 'acao', 'dados'].map((column) => ({ migration: 12, table: 'comandas_historico', column })),
  ...['tipo_pao_id', 'tipo_pao_nome_snapshot', 'acrescimo_pao_snapshot'].map((column) => ({ migration: 4, table: 'itens_pedido', column })),
  { migration: 2, table: 'configuracoes_loja', column: 'modo_operacao' },
  ...['codigo', 'filtros_config', 'colunas_config', 'limite_linhas', 'ativo'].map((column) => ({ migration: 10, table: 'catalogo_relatorios', column })),
  ...['installation_id', 'credencial_hash', 'status', 'turno_ativo'].map((column) => ({ migration: 6, table: 'dispositivos_impressao', column })),
  ...['codigo_hash', 'dispositivo_id', 'expira_em', 'usado_em'].map((column) => ({ migration: 6, table: 'pareamentos_impressao', column })),
  ...['dispositivo_id', 'destino', 'dedup_key', 'disponivel_em', 'envio_iniciado_em', 'enviado_em', 'resultado'].map((column) => ({ migration: 6, table: 'impressoes', column })),
  ...['metodo_impressao', 'imprimir_pedidos_painel'].map((column) => ({ migration: 2, table: 'configuracoes_loja', column })),
  ...['ativo', 'pix_habilitado', 'credito_habilitado', 'handle', 'credencial_id', 'backend_public_url', 'redirect_url', 'assured_installments', 'versao'].map((column) => ({ migration: 8, table: 'infinitepay_configuracoes', column })),
  ...['handle', 'api_key_ciphertext', 'key_version'].map((column) => ({ migration: 8, table: 'infinitepay_credenciais', column })),
  ...['fluxo_pagamento', 'liberado_operacionalmente_em', 'confirmacao_liberacao_id'].map((column) => ({ migration: 8, table: 'pedidos', column })),
  ...['pedido_id', 'order_nsu', 'estado', 'valor_centavos', 'metodos_permitidos', 'payload_json', 'payload_hash', 'credencial_id', 'handle_snapshot', 'checkout_url', 'valid_until', 'criacao_iniciada_em'].map((column) => ({ migration: 8, table: 'infinitepay_tentativas', column })),
  ...['pedido_id', 'tentativa_id', 'transaction_nsu', 'amount', 'paid_amount', 'capture_method', 'classificacao', 'provider_verified_at', 'evidence_json'].map((column) => ({ migration: 8, table: 'infinitepay_transacoes', column })),
  ...['transacao_id', 'pedido_id', 'tentativa_id', 'elegivel', 'verificado_em', 'consulta_json', 'evidencia_json', 'hash_evidencia'].map((column) => ({ migration: 8, table: 'infinitepay_confirmacoes', column })),
  ...['infinitepay_inbox', 'eventos_outbox'].flatMap((table) => ['estado', 'tentativas', 'disponivel_em', 'lease_ate', 'lease_token', 'ultimo_erro', 'criado_em', 'atualizado_em'].map((column) => ({ migration: 9, table, column }))),
  ...['tentativa_id', 'transaction_nsu', 'slug', 'origem', 'event_type', 'dedup_key', 'resultado_json'].map((column) => ({ migration: 9, table: 'infinitepay_inbox', column })),
  ...['pedido_id', 'tipo', 'event_id', 'payload'].map((column) => ({ migration: 9, table: 'eventos_outbox', column })),
]);

const SCHEMA_INDEXES = Object.freeze([
  { migration: 19, name: 'itens_pedido_segundo_sabor_idx' },
  ...['caixas_um_aberto_idx', 'caixa_movimentos_caixa_idx', 'caixa_movimentos_data_idx'].map((name) => ({ migration: 16, name })),
  { migration: 15, name: 'comandas_fechamentos_recebido_idx' },
  { migration: 14, name: 'pedidos_cozinha_local_idx' },
  { migration: 13, name: 'pedidos_comanda_id_idx' },
  { migration: 12, name: 'comandas_mesa_ativa_unique' },
  { migration: 10, name: 'catalogo_relatorios_codigo_unique' },
  { migration: 6, name: 'impressoes_destino_fila_idx' },
  { migration: 6, name: 'impressoes_dedup_key_unique' },
  ...['pedidos_liberacao_operacional_idx', 'infinitepay_tentativas_pedido_id_unique', 'infinitepay_tentativas_order_nsu_unique', 'infinitepay_transacoes_transaction_nsu_unique', 'infinitepay_confirmacoes_transacao_id_unique'].map((name) => ({ migration: 8, name })),
  ...['infinitepay_inbox_dedup_key_unique', 'infinitepay_inbox_fila_idx', 'eventos_outbox_event_id_unique', 'eventos_outbox_fila_idx'].map((name) => ({ migration: 9, name })),
]);

export const FINAL_DOMAIN_TABLES = Object.freeze(
    Object.entries(CREATED_TABLES_BY_MIGRATION)
        .sort(([left], [right]) => Number(left) - Number(right))
        .flatMap(([, tables]) => tables),
);

export class TestIntegrityError extends Error {
    constructor(message, code, details = {}) {
        super(message);
        this.name = 'TestIntegrityError';
        this.code = code;
        this.details = details;
    }
}

const migrationNumber = (name) => {
    const match = /^(\d{3})_[a-z0-9_]+\.js$/i.exec(String(name));
    return match ? Number(match[1]) : null;
};

const seedNumber = (name) => {
    const match = /^(\d{3})_[a-z0-9_]+\.js$/i.exec(String(name));
    return match ? Number(match[1]) : null;
};

function assertSequentialFiles(items, { total, kind, numberOf }) {
    if (!Array.isArray(items) || items.length !== total) {
        throw new TestIntegrityError(`Manifesto local deve conter exatamente ${total} ${kind}.`, `${kind.toUpperCase()}_LOCAL_COUNT_INVALID`, { expected: total, actual: items?.length ?? null });
    }
    const numbers = items.map((item) => numberOf(item));
    if (numbers.some((number) => number == null)) {
        throw new TestIntegrityError(`Nome local de ${kind} invalido.`, `${kind.toUpperCase()}_LOCAL_NAME_INVALID`);
    }
    if (new Set(numbers).size !== numbers.length) {
        throw new TestIntegrityError(`${kind} locais possuem numeracao duplicada.`, `${kind.toUpperCase()}_LOCAL_DUPLICATE`);
    }
    const expected = Array.from({ length: total }, (_, index) => index + 1);
    const sorted = [...numbers].sort((left, right) => left - right);
    if (JSON.stringify(sorted) !== JSON.stringify(expected)) {
        throw new TestIntegrityError(`${kind} locais possuem lacuna ou numeracao fora do intervalo esperado.`, `${kind.toUpperCase()}_LOCAL_GAP`, { expected, actual: sorted });
    }
}

export function validateLocalMigrationNames(names, expectedTotal = EXPECTED_MIGRATION_TOTAL) {
    assertSequentialFiles(names, { total: expectedTotal, kind: 'migration', numberOf: migrationNumber });
    return [...names].sort((left, right) => migrationNumber(left) - migrationNumber(right));
}

export function validateLocalSeedDescriptors(descriptors, expectedTotal = EXPECTED_SEED_TOTAL) {
    const beverages = descriptors.find((item) => item?.file === BEVERAGE_IMAGES_SEED);
    const ordered = descriptors.filter((item) => item?.file !== BEVERAGE_IMAGES_SEED);
    assertSequentialFiles(ordered.map((item) => item?.file), {
      total: expectedTotal - Number(Boolean(beverages)), kind: 'seed', numberOf: seedNumber,
    });
    if (ordered.length + Number(Boolean(beverages)) !== descriptors.length) {
      throw new TestIntegrityError('Manifesto local de seeds contem arquivo duplicado.', 'SEED_LOCAL_DUPLICATE');
    }
    if (descriptors.some((descriptor) => !/^[0-9a-f]{64}$/i.test(descriptor?.checksum ?? ''))) {
        throw new TestIntegrityError('Manifesto local de seeds possui checksum ausente ou invalido.', 'SEED_LOCAL_CHECKSUM_INVALID');
    }
    ordered.sort((left, right) => seedNumber(left.file) - seedNumber(right.file));
    if (beverages) ordered.splice(6, 0, beverages);
    return ordered;
}

function assertLock(lock, appliedCount) {
    if (appliedCount === 0 && lock == null) return;
    if (!lock || Number(lock.rows) !== 1 || Number(lock.locked ?? 0) !== 0) {
        throw new TestIntegrityError('Lock de migrations ausente, duplicado ou ativo.', 'MIGRATION_LOCK_UNSAFE', { rows: lock?.rows ?? null, locked: lock?.locked ?? null });
    }
}

export function inspectMigrationHistory(appliedRows, localNames, options = {}) {
    const local = validateLocalMigrationNames(localNames, options.expectedTotal ?? EXPECTED_MIGRATION_TOTAL);
    const rows = appliedRows ?? [];
    const names = rows.map((row) => row?.name);
    if (names.some((name) => typeof name !== 'string')) {
        throw new TestIntegrityError('Historico contem nome de migration invalido.', 'MIGRATION_HISTORY_NAME_INVALID');
    }
    if (new Set(names).size !== names.length) {
        throw new TestIntegrityError('Historico contem migration duplicada.', 'MIGRATION_HISTORY_DUPLICATE', { names });
    }
    const extra = names.filter((name) => !local.includes(name));
    if (extra.length) {
        throw new TestIntegrityError('Historico contem migration desconhecida.', 'MIGRATION_HISTORY_UNKNOWN', { extra });
    }
    const expectedPrefix = local.slice(0, names.length);
    if (JSON.stringify(names) !== JSON.stringify(expectedPrefix)) {
        throw new TestIntegrityError('Historico de migrations nao forma prefixo exato na ordem de aplicacao.', 'MIGRATION_HISTORY_NOT_PREFIX', { expectedPrefix, actual: names });
    }
    assertLock(options.lock, names.length);

    let checksumStatus = MIGRATION_CHECKSUM_UNVERIFIABLE;
    if (options.trustedChecksums) {
        for (const row of rows) {
            const trusted = options.trustedChecksums[row.name];
            if (!trusted || !row.checksum_sha256 || trusted !== row.checksum_sha256) {
                throw new TestIntegrityError('Checksum historico de migration divergente ou ausente.', 'MIGRATION_CHECKSUM_MISMATCH', { migration: row.name });
            }
        }
        checksumStatus = 'CHECKSUM_MIGRATION_VERIFICADO';
    }

    return {
        applied: names.length,
        total: local.length,
        complete: names.length === local.length,
        pending: local.slice(names.length),
        names,
        checksum_status: checksumStatus,
    };
}

export function inspectSeedHistory(appliedRows, descriptors, options = {}) {
  const local = validateLocalSeedDescriptors(descriptors, options.expectedTotal ?? EXPECTED_SEED_TOTAL);
  const rows = appliedRows ?? [];
  const names = rows.map((row) => row?.nome_arquivo);
  if (names.some((name) => typeof name !== 'string')) {
    throw new TestIntegrityError('Controle de seeds contem nome invalido.', 'SEED_HISTORY_NAME_INVALID');
  }
  if (new Set(names).size !== names.length) {
    throw new TestIntegrityError('Controle de seeds contem arquivo duplicado.', 'SEED_HISTORY_DUPLICATE', { names });
  }
  const localFiles = local.map((descriptor) => descriptor.file);
  const extra = names.filter((name) => !localFiles.includes(name));
  if (extra.length) {
    throw new TestIntegrityError('Controle de seeds contem arquivo desconhecido.', 'SEED_HISTORY_UNKNOWN', { extra });
  }
  // O catálogo de bebidas saiu na main antes das comandas. A homologação
  // aplicou os seeds de atendimento primeiro e pode receber as bebidas depois.
  const coreNames = names.filter((name) => name !== BEVERAGE_IMAGES_SEED);
  const expectedPrefix = localFiles.filter((name) => name !== BEVERAGE_IMAGES_SEED).slice(0, coreNames.length);
  const beveragesPosition = names.indexOf(BEVERAGE_IMAGES_SEED);
  if (JSON.stringify(coreNames) !== JSON.stringify(expectedPrefix) || (beveragesPosition >= 0 && beveragesPosition < 6)) {
    throw new TestIntegrityError('Seeds aplicados nao formam prefixo exato do manifesto.', 'SEED_HISTORY_NOT_PREFIX', { expectedPrefix, actual: names });
  }
  const byName = new Map(local.map((descriptor) => [descriptor.file, descriptor]));
  for (const row of rows) {
    if (!matchesSeedChecksum(byName.get(row.nome_arquivo), row.checksum_sha256)) {
      throw new TestIntegrityError('Checksum de seed aplicado diverge do manifesto versionado.', 'SEED_CHECKSUM_MISMATCH', { seed: row.nome_arquivo });
    }
  }
  return {
    applied: names.length,
    total: local.length,
    complete: names.length === local.length,
    pending: localFiles.filter((name) => !names.includes(name)),
    names,
  };
}

export function expectedTablesForMigrationCount(migrationCount) {
    if (!Number.isInteger(migrationCount) || migrationCount < 0 || migrationCount > EXPECTED_MIGRATION_TOTAL) {
        throw new TestIntegrityError('Quantidade de migrations invalida para classificar schema.', 'MIGRATION_COUNT_INVALID', { migrationCount });
    }
    if (migrationCount === 0) return [];
    const tables = ['knex_migrations', 'knex_migrations_lock'];
    for (const [number, created] of Object.entries(CREATED_TABLES_BY_MIGRATION)) {
        if (Number(number) <= migrationCount) tables.push(...created);
    }
    return [...new Set(tables)].sort();
}


export function classifyTestDatabase({ tableNames, migrations, seeds }) {
    const actual = [...new Set(tableNames ?? [])].sort();
    const expected = expectedTablesForMigrationCount(migrations.applied);
    const actualSet = new Set(actual);
    const expectedSet = new Set(expected);
    const missing = expected.filter((table) => !actualSet.has(table));
    const unknown = actual.filter((table) => !expectedSet.has(table));
    // As cinco seeds já eram válidas antes da correção do gatilho de impressão.
    const appliedBaseSeeds = seeds.applied - Number(seeds.names?.includes(BEVERAGE_IMAGES_SEED) ?? false);
    const stageMismatch = (appliedBaseSeeds > 0 && migrations.applied < 10) || (appliedBaseSeeds >= 6 && migrations.applied < 11) || (appliedBaseSeeds >= 7 && migrations.applied < 12) || (appliedBaseSeeds >= 8 && migrations.applied < 13) || (appliedBaseSeeds >= 9 && migrations.applied < 14) || (appliedBaseSeeds >= 10 && migrations.applied < 15) || (appliedBaseSeeds >= 11 && migrations.applied < 16) || (appliedBaseSeeds >= 12 && migrations.applied < 18);
    if (missing.length || unknown.length || stageMismatch) {
        return { state: 'TEST_INSEGURO', missing, unknown, stage_mismatch: stageMismatch };
    }
    if (migrations.applied === 0 && seeds.applied === 0) return { state: 'TEST_VAZIO', missing: [], unknown: [], stage_mismatch: false };
    if (migrations.complete && seeds.complete) return { state: 'TEST_COMPLETO', missing: [], unknown: [], stage_mismatch: false };
    return { state: 'TEST_PREFIXO_ATUALIZAVEL', missing: [], unknown: [], stage_mismatch: false };
}

export function inspectSchemaFeatures({ columns = [], indexes = [] }, migrationCount) {
    const columnSet = new Set(columns.map((item) => `${item.table_name ?? item.table}:${item.column_name ?? item.column}`));
    const indexSet = new Set(indexes.map((item) => item.indexname ?? item.name));
    const missingColumns = SCHEMA_COLUMNS
        .filter((item) => item.migration <= migrationCount && !columnSet.has(`${item.table}:${item.column}`));
    const prematureColumns = SCHEMA_COLUMNS
        .filter((item) => item.migration > migrationCount && columnSet.has(`${item.table}:${item.column}`));
    const missingIndexes = SCHEMA_INDEXES
        .filter((item) => item.migration <= migrationCount && !indexSet.has(item.name));
    const prematureIndexes = SCHEMA_INDEXES
        .filter((item) => item.migration > migrationCount && indexSet.has(item.name));
    if (missingColumns.length || prematureColumns.length || missingIndexes.length || prematureIndexes.length) {
        throw new TestIntegrityError('Colunas ou indices nao correspondem ao estagio indicado pelo historico de migrations.', 'SCHEMA_FEATURE_MISMATCH', {
            missingColumns, prematureColumns, missingIndexes, prematureIndexes,
        });
    }
    return { valid: true };
}

export function parseAuthorizationList(value) {
    if (!value?.trim()) return [];
    return value.split(',').map((item) => item.trim()).filter(Boolean);
}

export function assertExactAuthorization(pending, authorized, kind) {
    if (JSON.stringify(pending) !== JSON.stringify(authorized)) {
        throw new TestIntegrityError(`Autorizacao de ${kind} deve corresponder exatamente aos arquivos pendentes e na mesma ordem.`, `${kind.toUpperCase()}_AUTHORIZATION_MISMATCH`, { pending, authorized });
    }
}

export function assertSnapshotUnchanged(before, after) {
    if (!before?.fingerprint || !after?.fingerprint || before.fingerprint !== after.fingerprint) {
        throw new TestIntegrityError('Snapshot somente leitura de development mudou durante a operacao; trate como interferencia externa e interrompa.', 'DEVELOPMENT_SNAPSHOT_CHANGED');
    }
    return true;
}
