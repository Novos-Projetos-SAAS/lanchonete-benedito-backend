import { PERMISSIONS } from '../../../config/constants.js';

const permissions = [
  ...PERMISSIONS.map((nome) => ({ nome, descricao: `Permite ${nome.replace('.', ': ')}` })),
  { nome: 'notificacoes.receber', descricao: 'Permite receber pedidos na inbox, Socket.IO e Web Push' },
  { nome: 'usuarios.redefinir_senha', descricao: 'Permite redefinir a senha de outro colaborador ativo' },
  { nome: 'convites.listar', descricao: 'Permite listar convites de colaboradores sem acessar tokens' },
  { nome: 'convites.gerenciar', descricao: 'Permite criar, revogar e reemitir convites de colaboradores' },
  { nome: 'infinitepay.visualizar', descricao: 'Permite consultar configuração InfinitePay sem credenciais' },
  { nome: 'infinitepay.configurar', descricao: 'Permite configurar modalidades e substituir credenciais InfinitePay' },
  { nome: 'pagamentos.listar', descricao: 'Permite consultar tentativas e pagamentos online' },
  { nome: 'pagamentos.conciliar', descricao: 'Permite solicitar verificação oficial de pagamentos online' },
  { nome: 'paes.listar', descricao: 'Permite consultar tipos de pão' },
  { nome: 'paes.gerenciar', descricao: 'Permite cadastrar, editar e desativar tipos de pão' },
];

export async function apply(trx) {
  await trx('niveis_acesso').insert([
    { nome: 'admin', descricao: 'Acesso administrativo total', ativo: true },
    { nome: 'atendente', descricao: 'Permissoes definidas individualmente', ativo: true },
    { nome: 'entregador', descricao: 'Permissoes definidas individualmente', ativo: true },
  ]).onConflict('nome').ignore();

  await trx('permissoes').insert(permissions).onConflict('nome').ignore();
}
