import { money, timestamps } from '../migrationHelpers.js';

export async function up(knex) {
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
  await knex.raw(`
    INSERT INTO permissoes (nome, descricao) VALUES
      ('paes.listar', 'Permite consultar tipos de pão'),
      ('paes.gerenciar', 'Permite cadastrar, editar e desativar tipos de pão')
    ON CONFLICT (nome) DO NOTHING
  `);
}

export async function down(knex) {
  await knex.schema.dropTable('tipos_pao');
  await knex('permissoes').whereIn('nome', ['paes.listar', 'paes.gerenciar']).delete();
}
