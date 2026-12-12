export async function apply(trx) {
  await trx('niveis_acesso').insert({
    nome: 'garcom',
    descricao: 'Atende mesas, lanca pedidos e confirma entregas',
    ativo: true,
  }).onConflict('nome').ignore();

  await trx('permissoes').insert({
    nome: 'comandas.entregar',
    descricao: 'Confirma a entrega de pedidos prontos na mesa',
  }).onConflict('nome').ignore();
}
