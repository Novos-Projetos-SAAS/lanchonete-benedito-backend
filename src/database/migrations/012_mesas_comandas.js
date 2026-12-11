import { money, timestamps } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('mesas', (table) => {
    table.bigIncrements('id');
    table.string('numero', 30).notNullable().unique();
    table.string('nome', 100);
    table.boolean('ativo').notNullable().defaultTo(true);
    timestamps(table, knex);
    table.check("length(btrim(numero)) > 0 AND numero = btrim(numero)", [], 'mesas_numero_check');
  });

  await knex.schema.createTable('comandas', (table) => {
    table.bigIncrements('id');
    table.bigInteger('mesa_id').references('id').inTable('mesas').onDelete('RESTRICT');
    table.string('cliente_nome', 120);
    table.string('status', 30).notNullable().defaultTo('ABERTA');
    table.integer('versao').notNullable().defaultTo(1);
    money(table, 'total', { defaultValue: 0 });
    table.bigInteger('aberto_por_usuario_id').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.bigInteger('fechado_por_usuario_id').references('id').inTable('usuarios').onDelete('RESTRICT');
    table.timestamp('aberto_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('fechado_em', { useTz: true });
    table.text('motivo_cancelamento');
    timestamps(table, knex);
    table.index(['status', 'aberto_em']);
    table.index(['mesa_id', 'aberto_em']);
    table.check("status IN ('ABERTA','AGUARDANDO_PAGAMENTO','PAGA','CANCELADA')", [], 'comandas_status_check');
    table.check('versao > 0 AND total >= 0', [], 'comandas_valores_check');
    table.check("((status IN ('ABERTA','AGUARDANDO_PAGAMENTO') AND fechado_em IS NULL AND fechado_por_usuario_id IS NULL) OR (status IN ('PAGA','CANCELADA') AND fechado_em IS NOT NULL AND fechado_por_usuario_id IS NOT NULL AND fechado_em >= aberto_em))", [], 'comandas_fechamento_check');
    table.check("((status = 'CANCELADA' AND motivo_cancelamento IS NOT NULL AND length(btrim(motivo_cancelamento)) > 0) OR (status <> 'CANCELADA' AND motivo_cancelamento IS NULL))", [], 'comandas_cancelamento_check');
    table.check("status <> 'PAGA' OR total > 0", [], 'comandas_paga_total_check');
  });

  await knex.raw("CREATE UNIQUE INDEX comandas_mesa_ativa_unique ON comandas (mesa_id) WHERE mesa_id IS NOT NULL AND status IN ('ABERTA','AGUARDANDO_PAGAMENTO')");

  await knex.schema.createTable('comandas_historico', (table) => {
    table.bigIncrements('id');
    table.bigInteger('comanda_id').notNullable().references('id').inTable('comandas').onDelete('RESTRICT');
    table.bigInteger('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.string('acao', 50).notNullable();
    table.jsonb('dados').notNullable().defaultTo('{}');
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index(['comanda_id', 'id']);
    table.check("length(btrim(acao)) > 0 AND jsonb_typeof(dados) = 'object'", [], 'comandas_historico_dados_check');
  });
}

export async function down(knex) {
  // Nao apagar dados operacionais ao desfazer a fundacao.
  await knex.raw(`
    LOCK TABLE mesas, comandas, comandas_historico IN ACCESS EXCLUSIVE MODE;
    DO $guard$
    BEGIN
      IF EXISTS (SELECT 1 FROM mesas) OR EXISTS (SELECT 1 FROM comandas) OR EXISTS (SELECT 1 FROM comandas_historico) THEN
        RAISE EXCEPTION 'Rollback bloqueado: preserve os dados de mesas e comandas.';
      END IF;
    END;
    $guard$;
  `);
  await knex.schema.dropTable('comandas_historico');
  await knex.schema.dropTable('comandas');
  await knex.schema.dropTable('mesas');
}
