export const firstPrintKey = (orderId) => `pedido:${orderId}:comanda`;

export function kitchenPrintState(order, job) {
  switch (job?.status) {
    case 'CONCLUIDA': return 'IMPRESSO';
    case 'FALHOU': return 'FALHOU';
    case 'RESULTADO_INDETERMINADO': return 'SEM_CONFIRMACAO';
    case 'EM_PROCESSAMENTO': return 'IMPRIMINDO';
    case 'PENDENTE': return job.resultado === 'FALHA_ANTES_ENVIO' ? 'ERRO_RETENTATIVA' : 'NA_FILA';
    default: return order.impressao_cozinha_dispensada_em ? 'DISPENSADA' : 'NAO_SOLICITADA';
  }
}
