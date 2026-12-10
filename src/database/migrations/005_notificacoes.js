import { timestamps } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('push_subscriptions', (table) => {
    table.bigIncrements('id');
    table.bigInteger('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('CASCADE');
    table.text('endpoint').notNullable().unique();
    table.text('p256dh').notNullable();
    table.text('auth').notNullable();
    table.bigInteger('expiration_time');
    table.string('dispositivo_nome', 120);
    table.boolean('ativo').notNullable().defaultTo(true);
    table.timestamp('ultimo_sucesso_em', { useTz: true });
    table.timestamp('ultima_falha_em', { useTz: true });
    timestamps(table, knex);
    table.index(['usuario_id', 'ativo']);
  });

  await knex.schema.createTable('notificacoes', (table) => {
    table.bigIncrements('id');
    table.bigInteger('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('CASCADE');
    table.string('tipo', 60).notNullable();
    table.string('titulo', 140).notNullable();
    table.text('corpo').notNullable();
    table.bigInteger('pedido_id').references('id').inTable('pedidos').onDelete('SET NULL');
    table.string('dedup_key', 180).notNullable();
    table.timestamp('lida_em', { useTz: true });
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(['usuario_id', 'dedup_key']);
    table.index(['usuario_id', 'lida_em', 'criado_em']);
  });

  await knex.schema.createTable('entregas_push', (table) => {
    table.bigIncrements('id');
    table.bigInteger('notificacao_id').notNullable().references('id').inTable('notificacoes').onDelete('CASCADE');
    table.bigInteger('subscription_id').notNullable().references('id').inTable('push_subscriptions').onDelete('CASCADE');
    table.string('status', 20).notNullable().defaultTo('PENDENTE');
    table.integer('tentativas').notNullable().defaultTo(0);
    table.timestamp('proxima_tentativa_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.text('ultimo_erro_sanitizado');
    timestamps(table, knex);
    table.unique(['notificacao_id', 'subscription_id']);
    table.index(['status', 'proxima_tentativa_em']);
    table.check("status IN ('PENDENTE','ENVIADO','FALHOU','DESCARTADO')", [], 'entregas_push_status_check');
    table.check('tentativas >= 0', [], 'entregas_push_tentativas_check');
  });
}

export async function down(knex) {
  await knex.schema.dropTable('entregas_push');
  await knex.schema.dropTable('notificacoes');
  await knex.schema.dropTable('push_subscriptions');
}
