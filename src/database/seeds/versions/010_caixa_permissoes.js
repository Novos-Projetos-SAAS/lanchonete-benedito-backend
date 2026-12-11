export async function apply(trx) {
  await trx('permissoes').insert([
    { nome: 'caixa.listar', descricao: 'Consultar caixa e relatorios de recebimentos' },
    { nome: 'caixa.abrir', descricao: 'Abrir caixa' },
    { nome: 'caixa.movimentar', descricao: 'Registrar sangria e suprimento' },
    { nome: 'caixa.fechar', descricao: 'Conferir e fechar caixa' },
  ]).onConflict('nome').ignore();
}
