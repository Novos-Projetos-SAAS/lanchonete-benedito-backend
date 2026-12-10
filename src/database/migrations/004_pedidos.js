import { money, timestamps } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('metodos_pagamento', (table) => {
    table.bigIncrements('id');
    table.string('codigo', 40).notNullable().unique();
    table.string('nome', 100).notNullable();
    table.boolean('ativo').notNullable().defaultTo(true);
    table.integer('ordem_exibicao').notNullable().defaultTo(0);
    timestamps(table, knex);
    table.check('ordem_exibicao >= 0', [], 'metodos_pagamento_ordem_check');
  });

  await knex.schema.createTable('pedidos', (table) => {
    table.bigIncrements('id');
    table.string('codigo_acompanhamento', 64).notNullable().unique();
    table.string('canal_pedido', 20).notNullable();
    table.string('cliente_nome', 120).notNullable();
    table.string('cliente_telefone', 20).notNullable();
    table.string('tipo_entrega', 20).notNullable();
    table.string('endereco_logradouro', 160);
    table.string('endereco_numero', 30);
    table.boolean('endereco_sem_numero').notNullable().defaultTo(false);
    table.string('endereco_bairro', 100);
    table.string('endereco_cidade', 100);
    table.string('endereco_uf', 2);
    table.string('endereco_complemento', 160);
    table.string('endereco_referencia', 200);
    table.bigInteger('metodo_pagamento_id').notNullable().references('id').inTable('metodos_pagamento').onDelete('RESTRICT');
    table.string('metodo_pagamento_nome_snapshot', 100).notNullable();
    table.string('status', 30).notNullable().defaultTo('PENDENTE');
    table.string('status_pagamento', 20).notNullable().defaultTo('PENDENTE');
    money(table, 'subtotal');
    money(table, 'taxa_entrega', { defaultValue: 0 });
    money(table, 'desconto', { defaultValue: 0 });
    money(table, 'total');
    table.boolean('precisa_troco').notNullable().defaultTo(false);
    money(table, 'troco_para', { nullable: true });
    money(table, 'troco_previsto', { nullable: true });
    table.text('observacoes');
    table.text('motivo_cancelamento');
    table.bigInteger('criado_por_usuario_id').references('id').inTable('usuarios').onDelete('SET NULL');
    table.integer('versao').notNullable().defaultTo(1);
    timestamps(table, knex);
    table.timestamp('cancelado_em', { useTz: true });
    table.index(['criado_em', 'status']);
    table.index(['tipo_entrega', 'status']);
    table.index('cliente_telefone');
    table.check("canal_pedido IN ('WEB','PAINEL')", [], 'pedidos_canal_check');
    table.check("tipo_entrega IN ('ENTREGA','RETIRADA')", [], 'pedidos_entrega_check');
    table.check("status IN ('PENDENTE','EM_PREPARO','PRONTO_PARA_RETIRADA','SAIU_PARA_ENTREGA','ENTREGUE','CANCELADO')", [], 'pedidos_status_check');
    table.check("status_pagamento IN ('PENDENTE','PAGO','ESTORNADO')", [], 'pedidos_pagamento_check');
    table.check('subtotal >= 0 AND taxa_entrega >= 0 AND desconto >= 0 AND total >= 0', [], 'pedidos_valores_check');
    table.check('total = subtotal + taxa_entrega - desconto', [], 'pedidos_total_check');
    table.check('(precisa_troco = false AND troco_para IS NULL AND troco_previsto IS NULL) OR (precisa_troco = true AND troco_para > total AND troco_previsto = troco_para - total)', [], 'pedidos_troco_check');
    table.check("tipo_entrega = 'RETIRADA' OR (endereco_logradouro IS NOT NULL AND (endereco_numero IS NOT NULL OR endereco_sem_numero = true) AND endereco_bairro IS NOT NULL AND endereco_cidade IS NOT NULL AND endereco_uf IS NOT NULL)", [], 'pedidos_endereco_check');
  });

  await knex.schema.createTable('itens_pedido', (table) => {
    table.bigIncrements('id');
    table.bigInteger('pedido_id').notNullable().references('id').inTable('pedidos').onDelete('CASCADE');
    table.bigInteger('produto_id').references('id').inTable('produtos').onDelete('SET NULL');
    table.string('produto_nome_snapshot', 140).notNullable();
    table.string('categoria_nome_snapshot', 100).notNullable();
    table.string('tipo_produto_snapshot', 20).notNullable();
    table.integer('quantidade').notNullable();
    money(table, 'preco_base_snapshot');
    money(table, 'preco_unitario');
    money(table, 'subtotal');
    table.text('observacoes');
    timestamps(table, knex);
    table.index('pedido_id');
    table.index('produto_id');
    table.check('quantidade BETWEEN 1 AND 50', [], 'itens_pedido_quantidade_check');
    table.check('preco_base_snapshot >= 0 AND preco_unitario >= 0 AND subtotal >= 0', [], 'itens_pedido_valores_check');
  });

  await knex.schema.alterTable('itens_pedido', (table) => {
    table.bigInteger('tipo_pao_id').references('id').inTable('tipos_pao').onDelete('SET NULL');
    table.string('tipo_pao_nome_snapshot', 100);
    money(table, 'acrescimo_pao_snapshot', { defaultValue: 0 });
    table.check('acrescimo_pao_snapshot >= 0', [], 'itens_pedido_acrescimo_pao_check');
  });

  await knex.schema.createTable('itens_pedido_adicionais', (table) => {
    table.bigIncrements('id');
    table.bigInteger('item_pedido_id').notNullable().references('id').inTable('itens_pedido').onDelete('CASCADE');
    table.bigInteger('adicional_id').references('id').inTable('adicionais').onDelete('SET NULL');
    table.string('nome_snapshot', 120).notNullable();
    table.integer('quantidade_por_unidade').notNullable();
    money(table, 'preco_unitario_snapshot');
    money(table, 'subtotal');
    timestamps(table, knex);
    table.unique(['item_pedido_id', 'adicional_id']);
    table.check('quantidade_por_unidade BETWEEN 1 AND 20', [], 'itens_adicionais_quantidade_check');
    table.check('preco_unitario_snapshot >= 0 AND subtotal >= 0', [], 'itens_adicionais_valores_check');
  });

  await knex.schema.createTable('historico_status_pedidos', (table) => {
    table.bigIncrements('id');
    table.bigInteger('pedido_id').notNullable().references('id').inTable('pedidos').onDelete('RESTRICT');
    table.string('status_anterior', 30);
    table.string('status_novo', 30).notNullable();
    table.bigInteger('usuario_id').references('id').inTable('usuarios').onDelete('SET NULL');
    table.string('origem', 20).notNullable();
    table.text('motivo');
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index(['pedido_id', 'criado_em']);
    table.check("origem IN ('WEB','PAINEL','SISTEMA')", [], 'historico_origem_check');
    table.check("status_novo IN ('PENDENTE','EM_PREPARO','PRONTO_PARA_RETIRADA','SAIU_PARA_ENTREGA','ENTREGUE','CANCELADO')", [], 'historico_status_novo_check');
  });

  await knex.schema.createTable('idempotencia_requisicoes', (table) => {
    table.bigIncrements('id');
    table.string('chave', 200).notNullable().unique();
    table.string('endpoint', 300).notNullable();
    table.string('payload_hash', 64).notNullable();
    table.bigInteger('pedido_id').references('id').inTable('pedidos').onDelete('SET NULL');
    table.jsonb('resultado_json');
    table.string('estado', 20).notNullable().defaultTo('PROCESSANDO');
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('expira_em', { useTz: true }).notNullable();
    table.index('expira_em');
    table.check("estado IN ('PROCESSANDO','CONCLUIDO','FALHOU')", [], 'idempotencia_estado_check');
  });
}

export async function down(knex) {
  await knex.schema.dropTable('idempotencia_requisicoes');
  await knex.schema.dropTable('historico_status_pedidos');
  await knex.schema.dropTable('itens_pedido_adicionais');
  await knex.schema.dropTable('itens_pedido');
  await knex.schema.dropTable('pedidos');
  await knex.schema.dropTable('metodos_pagamento');
}
