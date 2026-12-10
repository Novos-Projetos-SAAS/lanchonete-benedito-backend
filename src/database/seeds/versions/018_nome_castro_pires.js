export async function apply(trx) {
  await trx('configuracoes_loja')
    .where({ id: 1 })
    .whereRaw('lower(btrim(nome_fantasia)) = ?', ['lanchonete benedito'])
    .update({ nome_fantasia: 'Castro Pires', atualizado_em: trx.fn.now() });
}
