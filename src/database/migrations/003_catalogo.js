import { money, timestamps } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('categorias_produtos', (table) => {
    table.bigIncrements('id');
    table.string('nome', 100).notNullable();
    table.string('slug', 120).notNullable();
    table.text('descricao');
    table.integer('ordem_exibicao').notNullable().defaultTo(0);
    table.boolean('ativo').notNullable().defaultTo(true);
    timestamps(table, knex);
    table.timestamp('deletado_em', { useTz: true });
    table.check('ordem_exibicao >= 0', [], 'categorias_ordem_check');
  });

  await knex.raw('CREATE UNIQUE INDEX categorias_slug_ativo_unique ON categorias_produtos (LOWER(slug)) WHERE deletado_em IS NULL');

  await knex.schema.createTable('produtos', (table) => {
    table.bigIncrements('id');
    table.bigInteger('categoria_id').notNullable().references('id').inTable('categorias_produtos').onDelete('RESTRICT');
    table.string('nome', 140).notNullable();
    table.text('descricao');
    table.string('tipo', 20).notNullable();
    money(table, 'preco_base', { nullable: true });
    table.string('imagem_url', 2048);
    table.boolean('ativo').notNullable().defaultTo(false);
    table.boolean('disponivel_hoje').notNullable().defaultTo(false);
    table.integer('ordem_exibicao').notNullable().defaultTo(0);
    timestamps(table, knex);
    table.timestamp('deletado_em', { useTz: true });
    table.index(['categoria_id', 'ativo', 'disponivel_hoje']);
    table.check("tipo IN ('LANCHE','PIZZA','PORCAO','BEBIDA','SUCO','SOBREMESA','ACAI','PASTEL','OUTRO')", [], 'produtos_tipo_check');
    table.check('preco_base IS NULL OR preco_base >= 0', [], 'produtos_preco_check');
    table.check('ordem_exibicao >= 0', [], 'produtos_ordem_check');
  });

  await knex.schema.createTable('adicionais', (table) => {
    table.bigIncrements('id');
    table.string('nome', 120).notNullable();
    table.text('descricao');
    money(table, 'preco');
    table.boolean('ativo').notNullable().defaultTo(true);
    table.boolean('disponivel_hoje').notNullable().defaultTo(true);
    table.integer('ordem_exibicao').notNullable().defaultTo(0);
    timestamps(table, knex);
    table.timestamp('deletado_em', { useTz: true });
    table.check('preco >= 0', [], 'adicionais_preco_check');
    table.check('ordem_exibicao >= 0', [], 'adicionais_ordem_check');
  });

  await knex.schema.createTable('produto_adicionais', (table) => {
    table.bigIncrements('id');
    table.bigInteger('produto_id').notNullable().references('id').inTable('produtos').onDelete('CASCADE');
    table.bigInteger('adicional_id').notNullable().references('id').inTable('adicionais').onDelete('RESTRICT');
    table.integer('max_quantidade_por_item').notNullable().defaultTo(1);
    table.boolean('ativo').notNullable().defaultTo(true);
    timestamps(table, knex);
    table.unique(['produto_id', 'adicional_id']);
    table.index('adicional_id');
    table.check('max_quantidade_por_item BETWEEN 1 AND 20', [], 'produto_adicionais_max_check');
  });

  await knex.schema.createTable('tipos_pao', (table) => {
    table.bigIncrements('id');
    table.string('codigo', 50).notNullable().unique();
    table.string('nome', 100).notNullable();
    money(table, 'acrescimo', { nullable: true });
    table.boolean('ativo').notNullable().defaultTo(false);
    table.integer('ordem_exibicao').notNullable().defaultTo(0);
    timestamps(table, knex);
    table.check('acrescimo >= 0', [], 'tipos_pao_acrescimo_check');
    table.check('NOT ativo OR acrescimo IS NOT NULL', [], 'tipos_pao_ativo_check');
    table.check("codigo <> 'FRANCES' OR NOT ativo OR acrescimo > 0", [], 'tipos_pao_frances_check');
  });

  await knex.schema.createTable('produto_tipos_pao', (table) => {
    table.bigIncrements('id');
    table.bigInteger('produto_id').notNullable().references('id').inTable('produtos').onDelete('CASCADE');
    table.bigInteger('tipo_pao_id').notNullable().references('id').inTable('tipos_pao').onDelete('RESTRICT');
    table.boolean('ativo').notNullable().defaultTo(true);
    timestamps(table, knex);
    table.unique(['produto_id', 'tipo_pao_id']);
    table.index('tipo_pao_id');
  });
}

export async function down(knex) {
  await knex.schema.dropTable('produto_tipos_pao');
  await knex.schema.dropTable('tipos_pao');
  await knex.schema.dropTable('produto_adicionais');
  await knex.schema.dropTable('adicionais');
  await knex.schema.dropTable('produtos');
  await knex.schema.dropTable('categorias_produtos');
}
