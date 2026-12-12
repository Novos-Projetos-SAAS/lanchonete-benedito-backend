export async function up(knex) {
  await knex.schema.alterTable('pedidos', (table) => {
    table.timestamp('impressao_cozinha_dispensada_em', { useTz: true });
  });
}

export async function down(knex) {
  await knex.schema.alterTable('pedidos', (table) => {
    table.dropColumn('impressao_cozinha_dispensada_em');
  });
}
