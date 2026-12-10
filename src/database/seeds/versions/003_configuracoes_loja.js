import { STORE_NAME } from '../../../config/brand.js';

export async function apply(trx) {
  await trx('configuracoes_loja').insert({
    id: 1,
    nome_fantasia: STORE_NAME,
    taxa_entrega: '0.00',
    aceitar_pedidos: false,
    modo_operacao: 'FECHADO_MANUAL',
    imprimir_automaticamente: false,
    metodo_impressao: 'DESABILITADA',
    tamanho_papel: '58mm',
    timezone: 'America/Sao_Paulo',
  }).onConflict('id').ignore();
}
