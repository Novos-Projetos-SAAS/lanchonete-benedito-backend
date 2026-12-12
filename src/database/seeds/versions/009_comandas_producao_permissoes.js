export async function apply(trx) {
  await trx('permissoes').insert([
    { nome: 'comandas.producao', descricao: 'Atualizar preparo e entrega de pedidos locais' },
  ]).onConflict('nome').ignore();
}
