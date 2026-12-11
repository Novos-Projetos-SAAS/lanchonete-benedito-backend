const permissions = [
  ['mesas.listar', 'Consultar mesas e ocupacao'],
  ['mesas.gerenciar', 'Cadastrar, editar e desativar mesas'],
  ['comandas.listar', 'Consultar comandas e historico'],
  ['comandas.abrir', 'Abrir comandas de consumo'],
  ['comandas.transferir', 'Transferir comandas entre mesas ou balcao'],
  ['comandas.cancelar', 'Cancelar comandas sem consumo'],
];

export async function apply(trx) {
  await trx('permissoes').insert(permissions.map(([nome, descricao]) => ({ nome, descricao }))).onConflict('nome').ignore();
}
