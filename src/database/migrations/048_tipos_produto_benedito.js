const existingTypes = "'CREPE', 'PASTEL', 'PIZZA', 'BEBIDA', 'SUCO', 'ACAI', 'OUTRO'";

const replaceTypeCheck = (knex, types) => knex.raw(`
  ALTER TABLE produtos
    DROP CONSTRAINT produtos_tipo_check,
    ADD CONSTRAINT produtos_tipo_check CHECK (tipo IN (${types}))
`);

export async function up(knex) {
  await replaceTypeCheck(knex, `${existingTypes}, 'LANCHE', 'PORCAO', 'SOBREMESA'`);
}

export async function down(knex) {
  await replaceTypeCheck(knex, existingTypes);
}
