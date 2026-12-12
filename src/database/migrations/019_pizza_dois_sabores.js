export async function up(knex) {
  await knex.schema.alterTable('itens_pedido', (table) => {
    table.bigInteger('segundo_sabor_id').references('id').inTable('produtos').onDelete('RESTRICT');
    table.string('segundo_sabor_nome_snapshot', 140);
    table.index('segundo_sabor_id', 'itens_pedido_segundo_sabor_idx');
    table.check(`(segundo_sabor_id IS NULL AND segundo_sabor_nome_snapshot IS NULL)
      OR (tipo_produto_snapshot = 'PIZZA' AND segundo_sabor_id IS NOT NULL
        AND segundo_sabor_nome_snapshot IS NOT NULL AND segundo_sabor_id IS DISTINCT FROM produto_id)`,
    [], 'itens_pedido_segundo_sabor_check');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('itens_pedido', (table) => {
    table.dropChecks('itens_pedido_segundo_sabor_check');
    table.dropColumns('segundo_sabor_id', 'segundo_sabor_nome_snapshot');
  });
}
