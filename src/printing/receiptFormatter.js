import { DateTime } from 'luxon';
import { STORE_NAME } from '../config/brand.js';
import { escapeHtml } from '../utils/sanitize.js';
import { orderItemName } from '../utils/orderItemName.js';

// eslint-disable-next-line no-control-regex
const clean = (value) => String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
const money = (value) => `R$ ${Number(value ?? 0).toFixed(2).replace('.', ',')}`;

function formatOrderDate(value) {
  // Snapshots antigos de segunda via podem ter perdido Date para {}.
  if (value == null || (typeof value === 'object' && !(value instanceof Date))) return 'Data/hora indisponivel';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Data/hora indisponivel';
  const zoned = DateTime.fromJSDate(date).setZone('America/Sao_Paulo');
  return zoned.isValid ? zoned.toFormat('dd/LL/yyyy HH:mm') : 'Data/hora indisponivel';
}

function wrap(line, columns) {
  const words = clean(line).split(' ');
  const lines = [];
  let current = '';
  for (const word of words) {
    if (word.length > columns) {
      if (current) lines.push(current);
      for (let index = 0; index < word.length; index += columns) lines.push(word.slice(index, index + columns));
      current = '';
    } else if (!current) current = word;
    else if (`${current} ${word}`.length <= columns) current += ` ${word}`;
    else { lines.push(current); current = word; }
  }
  if (current || !lines.length) lines.push(current);
  return lines;
}

export function receiptLines(order, { columns = 32, secondCopy = false } = {}) {
  const separator = '-'.repeat(columns);
  const lines = [
    STORE_NAME.toUpperCase(),
    ...(secondCopy ? ['*** 2ª VIA ***'] : []),
    separator,
    `PEDIDO #${order.id}`,
    formatOrderDate(order.criado_em),
    ...(order.comanda_id != null ? [
      `CONSUMO LOCAL - COMANDA #${clean(order.comanda_id)}`,
      order.mesa_numero_lancamento ? `Mesa no lancamento: ${clean(order.mesa_numero_lancamento)}` : 'Atendimento individual',
      `Cliente: ${clean(order.cliente_nome)}`,
      'LANCAMENTO - NAO E RECIBO',
    ] : [`${clean(order.tipo_entrega)} - ${clean(order.cliente_nome)}`, `Telefone: ${clean(order.cliente_telefone)}`]),
  ];
  if (order.tipo_entrega === 'ENTREGA') {
    lines.push(`Endereco: ${clean(order.endereco_logradouro)}, ${clean(order.endereco_sem_numero ? 'S/N' : order.endereco_numero)}`);
    lines.push(`${clean(order.endereco_bairro)} - ${clean(order.endereco_cidade)}/${clean(order.endereco_uf)}`);
    if (order.endereco_complemento) lines.push(`Compl.: ${clean(order.endereco_complemento)}`);
    if (order.endereco_referencia) lines.push(`Ref.: ${clean(order.endereco_referencia)}`);
  }
  lines.push(separator);
  for (const item of order.itens ?? []) {
    const category = clean(item.categoria_nome_snapshot) || clean(item.tipo_produto_snapshot);
    const product = clean(orderItemName(item));
    // A categoria precisa acompanhar o nome na mesma entrada da comanda:
    // nomes como "Calabresa" se repetem em pastéis e pizzas.
    const itemLabel = category ? `${category} - ${product}` : product;
    // Separar a descricao dos valores evita precos "soltos" quando a bobina
    // quebra uma linha longa (58 mm = 32 colunas).
    lines.push(`${item.quantidade}x ${itemLabel}`);
    if (item.tipo_pao_nome_snapshot) {
      const label = item.tipo_produto_snapshot === 'BEBIDA' ? 'Base' : 'Pao';
      lines.push(`  ${label}: ${clean(item.tipo_pao_nome_snapshot)} (+${money(item.acrescimo_pao_snapshot)})`);
    }
    for (const extra of item.adicionais ?? []) {
      const perUnit = Number(item.quantidade) > 1 ? ' por unidade' : '';
      lines.push(`  Adicional: ${extra.quantidade_por_unidade}x ${clean(extra.nome_snapshot)}${perUnit}`);
      // Este acrescimo ja esta incluso no valor total do item.
      lines.push(`  Acrescimo: ${money(extra.subtotal)}`);
    }
    if (item.observacoes) lines.push(`  Obs.: ${clean(item.observacoes)}`);
    lines.push(`  Total do item: ${money(item.subtotal)}`, '');
  }
  if (order.comanda_id != null) lines.push(separator, `TOTAL DO LANCAMENTO: ${money(order.total)}`, 'Pagamento na comanda');
  else lines.push(separator, `Subtotal: ${money(order.subtotal)}`, `Entrega: ${money(order.taxa_entrega)}`, `TOTAL: ${money(order.total)}`, `Pagamento: ${clean(order.metodo_pagamento_confirmado_nome ?? order.metodo_pagamento_nome_snapshot)}`);
  if (order.fluxo_pagamento === 'INFINITEPAY' && order.confirmacao_liberacao_id && order.liberado_operacionalmente_em) lines.push('PAGO ONLINE - NAO COBRAR');
  if (order.precisa_troco) lines.push(`Troco para: ${money(order.troco_para)}`, `Troco previsto: ${money(order.troco_previsto ?? Number(order.troco_para) - Number(order.total))}`);
  if (order.observacoes) lines.push(`Observacoes: ${clean(order.observacoes)}`);
  lines.push(separator, `Codigo: ${clean(order.codigo_acompanhamento)}`);
  return lines.flatMap((line) => line === separator ? [line] : wrap(line, columns));
}

export function formatTextReceipt(order, options) { return `${receiptLines(order, options).join('\n')}\n`; }

export function formatWrappedText(lines, columns = 32) {
  return `${lines.flatMap(line => wrap(line, columns)).join('\n')}\n`;
}

export function formatHtmlReceipt(order) {
  const body = receiptLines(order, { columns: 23 }).map((line) => {
    const text = escapeHtml(line) || '&nbsp;';
    const emphasized = line.startsWith('PEDIDO #') || line.startsWith('TOTAL:');
    return `<div>${emphasized ? `<strong>${text}</strong>` : text}</div>`;
  }).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Comanda #${escapeHtml(order.id)}</title><style>@page{margin:2mm}body{width:54mm;max-width:100%;margin:0;font:14px/1.35 ui-monospace,monospace;white-space:pre-wrap}div{overflow-wrap:anywhere}strong{font-size:16px}</style></head><body>${body}</body></html>`;
}
