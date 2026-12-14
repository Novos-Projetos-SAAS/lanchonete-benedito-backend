export const BASELINE_MIGRATIONS = Object.freeze([
  '001_identidade_acesso.js',
  '002_operacao_loja.js',
  '003_catalogo.js',
  '004_pedidos.js',
  '005_notificacoes.js',
  '006_impressao.js',
  '007_controle_seeds.js',
  '008_infinitepay_pagamentos.js',
  '009_infinitepay_processamento.js',
  '010_relatorios.js',
  '011_comanda_pendente.js',
  '012_mesas_comandas.js',
  '013_pedidos_consumo_local.js',
  '014_producao_consumo_local.js',
  '015_comandas_recebimentos.js',
  '016_caixa_movimentos.js',
  '017_atendimento_integridade.js',
  '018_comandas_estornos.js',
  '019_pizza_dois_sabores.js',
  '020_impressao_cozinha_opcional.js',
  '021_permitir_dispensa_impressao_cozinha.js',
  '022_impressao_extrato_comanda.js',
]);

async function readHistory(db) {
  if (!await db.schema.hasTable('knex_migrations')) return [];
  const history = await db('knex_migrations').orderBy('id').pluck('name');
  if (history.slice(0, BASELINE_MIGRATIONS.length).some((name, index) => name !== BASELINE_MIGRATIONS[index])) {
    throw new Error('Banco com histórico de migrations anterior. Preserve a base e use um banco novo para esta instalação.');
  }
  return history;
}

export async function assertCanMigrate(db) {
  if ((await readHistory(db)).length) return;
  const { rows } = await db.raw(`
    SELECT format('%I.%I', n.nspname, c.relname) AS objeto
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname <> 'information_schema'
      AND n.nspname !~ '^pg_'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      AND NOT (
        n.nspname = current_schema()
        AND c.relname IN ('knex_migrations', 'knex_migrations_lock', 'knex_migrations_id_seq', 'knex_migrations_lock_index_seq')
      )
    ORDER BY n.nspname, c.relname
    LIMIT 1
  `);
  if (rows.length) throw new Error(`A base inicial exige banco vazio. Objeto encontrado: ${rows[0].objeto}.`);
}

export async function ensureBaselineForSeeds(db) {
  if ((await readHistory(db)).length < BASELINE_MIGRATIONS.length) {
    throw new Error('Base inicial incompleta. Execute npm run db:migrate antes das seeds.');
  }
}
