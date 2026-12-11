export async function apply(trx) {
  await trx('permissoes').insert([
    { nome: 'comandas.fechar', descricao: 'Solicitar conta, reabrir antes de receber e registrar pagamento integral' },
  ]).onConflict('nome').ignore();
}
