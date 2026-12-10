import { timestamps } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('niveis_acesso', (table) => {
    table.bigIncrements('id');
    table.string('nome', 40).notNullable().unique();
    table.string('descricao', 255);
    table.boolean('ativo').notNullable().defaultTo(true);
    timestamps(table, knex);
  });

  await knex.schema.createTable('usuarios', (table) => {
    table.bigIncrements('id');
    table.bigInteger('nivel_acesso_id').notNullable().references('id').inTable('niveis_acesso').onDelete('RESTRICT');
    table.string('nome', 120).notNullable();
    table.string('email', 254).notNullable();
    table.string('senha_hash', 255).notNullable();
    table.boolean('ativo').notNullable().defaultTo(true);
    timestamps(table, knex);
    table.timestamp('deletado_em', { useTz: true });
    table.index('nivel_acesso_id');
  });

  await knex.raw('CREATE UNIQUE INDEX usuarios_email_ativo_unique ON usuarios (LOWER(email)) WHERE deletado_em IS NULL');

  await knex.schema.createTable('permissoes', (table) => {
    table.bigIncrements('id');
    table.string('nome', 100).notNullable().unique();
    table.string('descricao', 255).notNullable();
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('permissoes_usuarios', (table) => {
    table.bigIncrements('id');
    table.bigInteger('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('CASCADE');
    table.bigInteger('permissao_id').notNullable().references('id').inTable('permissoes').onDelete('CASCADE');
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(['usuario_id', 'permissao_id']);
    table.index('permissao_id');
  });

  await knex.schema.createTable('sessoes', (table) => {
    table.uuid('id').primary();
    table.bigInteger('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('CASCADE');
    table.string('refresh_token_hash', 64).notNullable().unique();
    table.timestamp('expira_em', { useTz: true }).notNullable();
    table.timestamp('revogada_em', { useTz: true });
    table.timestamp('ultimo_uso_em', { useTz: true });
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index(['usuario_id', 'revogada_em']);
  });

  await knex.schema.createTable('logs', (table) => {
    table.bigIncrements('id');
    table.bigInteger('usuario_id').references('id').inTable('usuarios').onDelete('SET NULL');
    table.string('tipo', 20).notNullable();
    table.string('acao', 100).notNullable();
    table.text('descricao').notNullable();
    table.string('metodo', 10);
    table.string('endpoint', 500);
    table.uuid('request_id');
    table.string('recurso_tipo', 80);
    table.string('recurso_id', 80);
    table.jsonb('payload').notNullable().defaultTo('{}');
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index(['criado_em', 'tipo']);
    table.index(['usuario_id', 'criado_em']);
    table.index('acao');
    table.check("tipo IN ('ACAO','ERRO','SEGURANCA','SISTEMA')", [], 'logs_tipo_check');
  });

  await knex.schema.createTable('convites_usuarios', (table) => {
    table.bigIncrements('id');
    table.string('email_normalizado', 254).notNullable();
    table.bigInteger('nivel_acesso_id').notNullable().references('id').inTable('niveis_acesso').onDelete('RESTRICT');
    table.string('token_hash', 64).notNullable().unique();
    table.string('status', 20).notNullable().defaultTo('PENDENTE');
    table.timestamp('expira_em', { useTz: true }).notNullable();
    table.timestamp('aceito_em', { useTz: true });
    table.timestamp('revogado_em', { useTz: true });
    table.bigInteger('criado_por_usuario_id').references('id').inTable('usuarios').onDelete('SET NULL');
    table.bigInteger('aceito_por_usuario_id').references('id').inTable('usuarios').onDelete('SET NULL');
    timestamps(table, knex);
    table.index(['email_normalizado', 'status']);
    table.index(['status', 'expira_em']);
    table.index('criado_por_usuario_id');
    table.check("status IN ('PENDENTE','ACEITO','EXPIRADO','REVOGADO')", [], 'convites_usuarios_status_check');
    table.check("status <> 'ACEITO' OR (aceito_em IS NOT NULL AND aceito_por_usuario_id IS NOT NULL)", [], 'convites_usuarios_aceite_check');
    table.check("status <> 'REVOGADO' OR revogado_em IS NOT NULL", [], 'convites_usuarios_revogacao_check');
  });
}

export async function down(knex) {
  await knex.schema.dropTable('convites_usuarios');
  await knex.schema.dropTable('logs');
  await knex.schema.dropTable('sessoes');
  await knex.schema.dropTable('permissoes_usuarios');
  await knex.schema.dropTable('permissoes');
  await knex.schema.dropTable('usuarios');
  await knex.schema.dropTable('niveis_acesso');
}
