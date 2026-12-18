// Replicação pontual do catálogo existente; preços serão definidos pelo administrador.
export async function up(knex) {
  const categories = await knex('categorias_produtos').whereNull('deletado_em')
    .whereRaw("LOWER(TRIM(nome)) IN ('lanches artesanais', 'lanches tradicionais')");
  const source = categories.filter((row) => row.nome.trim().toLowerCase() === 'lanches artesanais');
  const target = categories.filter((row) => row.nome.trim().toLowerCase() === 'lanches tradicionais');
  // Instalações novas e ambientes sem essas categorias não precisam da replicação.
  if (source.length !== 1 || target.length !== 1) return;
  const products = await knex('produtos').where({ categoria_id: source[0].id }).whereNull('deletado_em').orderBy('id');
  for (const product of products) {
    const exists = await knex('produtos').where({ categoria_id: target[0].id })
      .whereNull('deletado_em').whereRaw('LOWER(TRIM(nome)) = LOWER(TRIM(?))', [product.nome]).first('id');
    if (exists) continue;
    const values = { ...product };
    const id = values.id;
    for (const field of ['id', 'criado_em', 'atualizado_em', 'deletado_em']) delete values[field];
    const [copy] = await knex('produtos').insert({
      ...values,
      categoria_id: target[0].id,
      descricao: product.descricao?.replace(/hambúrguer artesanal/giu, 'hambúrguer tradicional') ?? null,
      preco_base: null,
      ativo: false,
      disponivel_hoje: false,
    }).returning('id');
    for (const table of ['produto_adicionais', 'produto_tipos_pao']) {
      const links = await knex(table).where({ produto_id: id });
      for (const link of links) {
        const fields = { ...link };
        for (const field of ['id', 'criado_em', 'atualizado_em']) delete fields[field];
        await knex(table).insert({ ...fields, produto_id: copy.id });
      }
    }
  }
}

// Não apagar cadastros que podem ter recebido preços ou pedidos após a replicação.
export async function down() {}
