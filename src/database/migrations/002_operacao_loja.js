import { money, timestamps } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('configuracoes_loja', (table) => {
    table.specificType('id', 'smallint').primary();
    table.string('nome_fantasia', 120).notNullable();
    table.string('telefone', 30);
    table.string('whatsapp', 30);
    table.text('endereco_trailer');
    table.text('referencia_trailer');
    table.string('logo_url', 2048);
    money(table, 'taxa_entrega', { defaultValue: 0 });
    table.integer('tempo_estimado_min');
    table.boolean('aceitar_pedidos').notNullable().defaultTo(false);
    table.boolean('imprimir_automaticamente').notNullable().defaultTo(false);
    table.string('nome_impressora', 120);
    table.string('tamanho_papel', 10).notNullable().defaultTo('58mm');
    table.string('timezone', 50).notNullable().defaultTo('America/Sao_Paulo');
    timestamps(table, knex);
    table.check('id = 1', [], 'configuracoes_loja_singleton_check');
    table.check('taxa_entrega >= 0', [], 'configuracoes_loja_taxa_check');
    table.check('tempo_estimado_min IS NULL OR tempo_estimado_min > 0', [], 'configuracoes_loja_tempo_check');
  });

  await knex.schema.createTable('horarios_funcionamento', (table) => {
    table.bigIncrements('id');
    table.specificType('dia_semana', 'smallint').notNullable();
    table.time('hora_inicio').notNullable();
    table.time('hora_fim').notNullable();
    table.boolean('ativo').notNullable().defaultTo(true);
    timestamps(table, knex);
    table.unique(['dia_semana', 'hora_inicio', 'hora_fim']);
    table.check('dia_semana BETWEEN 0 AND 6', [], 'horarios_dia_check');
    table.check('hora_inicio <> hora_fim', [], 'horarios_intervalo_check');
  });

  await knex.schema.alterTable('configuracoes_loja', (table) => {
    table.string('metodo_impressao', 30).notNullable().defaultTo('DESABILITADA');
    table.boolean('imprimir_pedidos_painel').notNullable().defaultTo(false);
  });

  await knex.raw("ALTER TABLE configuracoes_loja ADD CONSTRAINT configuracoes_loja_metodo_impressao_check CHECK (metodo_impressao IN ('DESABILITADA','ANDROID_BLUETOOTH','AGENTE_LEGADO'))");

  await knex.schema.alterTable('configuracoes_loja', (table) => {
    table
      .string('modo_operacao', 24)
      .notNullable()
      .defaultTo('FECHADO_MANUAL');
  });

  await knex.raw(`
    ALTER TABLE configuracoes_loja
    ADD CONSTRAINT configuracoes_loja_modo_operacao_check
    CHECK (
      modo_operacao IN (
        'AUTOMATICO',
        'ABERTO_MANUAL',
        'FECHADO_MANUAL'
      )
    )
  `);
}

export async function down(knex) {
  await knex.schema.dropTable('horarios_funcionamento');
  await knex.schema.dropTable('configuracoes_loja');
}
