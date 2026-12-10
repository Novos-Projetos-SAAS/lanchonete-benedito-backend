import { money, timestamps } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('produto_tipos_pao', (table) => {
    table.bigIncrements('id');
    table.bigInteger('produto_id').notNullable().references('id').inTable('produtos').onDelete('CASCADE');
    table.bigInteger('tipo_pao_id').notNullable().references('id').inTable('tipos_pao').onDelete('RESTRICT');
    table.boolean('ativo').notNullable().defaultTo(true);
    timestamps(table, knex);
    table.unique(['produto_id', 'tipo_pao_id']);
    table.index('tipo_pao_id');
  });
  await knex.schema.alterTable('itens_pedido', (table) => {
    table.bigInteger('tipo_pao_id').references('id').inTable('tipos_pao').onDelete('SET NULL');
    table.string('tipo_pao_nome_snapshot', 100);
    money(table, 'acrescimo_pao_snapshot', { defaultValue: 0 });
    table.check('acrescimo_pao_snapshot >= 0', [], 'itens_pedido_acrescimo_pao_check');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('itens_pedido', (table) => {
    table.dropColumns('tipo_pao_id', 'tipo_pao_nome_snapshot', 'acrescimo_pao_snapshot');
  });
  await knex.schema.dropTable('produto_tipos_pao');
}
