import PDFDocument from 'pdfkit';
import { DateTime } from 'luxon';
import { STORE_NAME } from '../config/brand.js';
import { AppError } from '../utils/AppError.js';
import { orderItemName } from '../utils/orderItemName.js';

const money = value => value == null ? '-' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));
const time = value => value == null ? '-' : DateTime.fromJSDate(new Date(value), { zone: 'America/Sao_Paulo' }).toFormat('dd/MM/yyyy HH:mm');
const itemLabel = item => {
  const category = String(item.categoria_nome_snapshot ?? '').trim() || String(item.tipo_produto_snapshot ?? '').trim();
  const name = orderItemName(item);
  return category ? category + ' - ' + name : name;
};
const separator = '----------------------------';

export function tabReceiptLines(data) {
  const { comanda, pedidos, fechamento } = data;
  const lines = [STORE_NAME, fechamento?.estorno ? 'COMPROVANTE ESTORNADO' : fechamento ? 'COMPROVANTE DE RECEBIMENTO' : 'EXTRATO DE CONSUMO - NÃO PAGO',
    'Documento não fiscal', 'Comanda #' + comanda.id, 'Mesa: ' + ((fechamento ? fechamento.mesa_numero_snapshot : comanda.mesa_numero) || 'Balcão'),
    'Abertura: ' + time(comanda.aberto_em), separator];
  for (const order of pedidos) {
    lines.push('Pedido #' + order.id + ' - ' + order.status);
    for (const item of order.itens) {
      lines.push(item.quantidade + 'x ' + itemLabel(item) + ' | ' + money(item.subtotal));
      if (item.tipo_pao_nome_snapshot) {
        const label = item.tipo_produto_snapshot === 'BEBIDA' ? 'Base' : 'Pão';
        lines.push(label + ': ' + item.tipo_pao_nome_snapshot);
      }
      for (const extra of item.adicionais) lines.push('  ' + extra.quantidade_por_unidade + 'x ' + extra.nome_snapshot + ' por unidade');
      if (item.observacoes) lines.push('Obs.: ' + item.observacoes);
    }
  }
  lines.push(separator, 'TOTAL: ' + money(comanda.total));
  if (fechamento) {
    lines.push('Recebido: ' + time(fechamento.recebido_em), 'Operador #' + fechamento.usuario_id);
    for (const payment of fechamento.pagamentos) {
      lines.push(payment.metodo_nome_snapshot + ': ' + money(payment.valor));
      if (payment.metodo_codigo_snapshot === 'DINHEIRO') lines.push('Entregue: ' + money(payment.valor_entregue), 'Troco: ' + money(payment.troco));
    }
    if (fechamento.estorno) lines.push(separator, 'ESTORNO INTEGRAL: ' + money(fechamento.estorno.total), time(fechamento.estorno.estornado_em),
      'Caixa #' + fechamento.estorno.caixa_id + ' | Operador #' + fechamento.estorno.usuario_id, 'Motivo: ' + fechamento.estorno.motivo);
    lines.push('SALDO: ' + money(0));
  }
  return lines;
}
export function cashReceiptLines(data) {
  const { caixa, resumo, grupos } = data;
  const lines = [STORE_NAME, 'FECHAMENTO DE CAIXA #' + caixa.id, 'Documento não fiscal', 'Abertura: ' + time(caixa.aberto_em),
    'Operador: ' + (caixa.aberto_por_nome || '#' + caixa.aberto_por), 'Fechamento: ' + time(caixa.fechado_em), 'Operador: ' + (caixa.fechado_por_nome || '#' + caixa.fechado_por), separator];
  for (const [label, value] of [['Saldo inicial', caixa.saldo_inicial], ['Recebimentos', resumo.recebimentos], ['Estornos', resumo.estornos], ['Líquido', resumo.liquido],
    ['Sangrias', resumo.sangrias], ['Suprimentos', resumo.suprimentos], ['Esperado', caixa.dinheiro_esperado], ['Contado', caixa.dinheiro_contado], ['Diferença', caixa.diferenca]]) lines.push(label + ': ' + money(value));
  if (caixa.motivo_diferenca) lines.push('Motivo: ' + caixa.motivo_diferenca);
  lines.push(separator, 'MOVIMENTOS POR ORIGEM E FORMA');
  for (const row of grupos) lines.push(row.tipo + ' / ' + row.origem + ' / ' + row.metodo, money(row.valor) + ' (' + row.quantidade + ' registros)');
  return lines;
}
export function thermalPdf(lines, widthMm) {
  const width = Number(widthMm) * 72 / 25.4;
  if (![58,80].includes(Number(widthMm))) throw new AppError('Largura de papel invalida.', 422, 'THERMAL_WIDTH');
  const margin = 9;
  const fontSize = 9;
  const text = lines.join('\n');
  const measure = new PDFDocument({ size: [width, 1000], margin });
  measure.resume();
  measure.font('Helvetica').fontSize(fontSize);
  const height = Math.ceil(measure.heightOfString(text, { width: width - margin * 2, lineGap: 2 }) + margin * 2 + 12);
  measure.end();
  if (height > 14000) throw new AppError('Comprovante longo demais para uma bobina. Consulte o extrato completo.', 422, 'THERMAL_LIMIT');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [width, Math.max(100, height)], margin, info: { Title: 'Comprovante térmico', Author: STORE_NAME } });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.font('Helvetica').fontSize(fontSize).text(text, { width: width - margin * 2, lineGap: 2 });
    doc.end();
  });
}
