export async function apply(trx) {
  await trx('permissoes').insert([
    { nome: 'comandas.lancar', descricao: 'Lancar pedidos de consumo local' },
    { nome: 'comandas.cancelar_pedido', descricao: 'Cancelar pedido de consumo local ainda nao enviado' },
  ]).onConflict('nome').ignore();
}
