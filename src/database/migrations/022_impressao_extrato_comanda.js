export async function up(knex) {
  await knex.raw(`
    ALTER TABLE impressoes
      DROP CONSTRAINT impressoes_tipo_check,
      DROP CONSTRAINT impressoes_pedido_tipo_check,
      ADD CONSTRAINT impressoes_tipo_check CHECK (tipo IN ('COMANDA', 'REIMPRESSAO', 'TESTE', 'EXTRATO')),
      ADD CONSTRAINT impressoes_pedido_tipo_check CHECK (
        (tipo = 'EXTRATO' AND pedido_id IS NULL)
        OR (tipo <> 'EXTRATO' AND (pedido_id IS NOT NULL OR tipo = 'TESTE'))
      )
  `);
}

export async function down(knex) {
  if (await knex('impressoes').where({ tipo: 'EXTRATO' }).first('id')) {
    throw new Error('Historico de impressao de extratos impede a reversao desta migration.');
  }
  await knex.raw(`
    ALTER TABLE impressoes
      DROP CONSTRAINT impressoes_tipo_check,
      DROP CONSTRAINT impressoes_pedido_tipo_check,
      ADD CONSTRAINT impressoes_tipo_check CHECK (tipo IN ('COMANDA', 'REIMPRESSAO', 'TESTE')),
      ADD CONSTRAINT impressoes_pedido_tipo_check CHECK (pedido_id IS NOT NULL OR tipo = 'TESTE')
  `);
}
