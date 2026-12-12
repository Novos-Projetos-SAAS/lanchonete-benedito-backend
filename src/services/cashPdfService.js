import { generateReportPdf } from './reportPdfService.js';
import { DateTime } from 'luxon';

const column = (chave, rotulo, tipo = 'text') => ({ chave, rotulo, tipo });
const columns = [
  column('dia', 'Data', 'date'), column('operador', 'Operador'), column('tipo', 'Movimento'), column('origem', 'Origem'),
  column('metodo', 'Forma'), column('vinculado', 'Em caixa', 'boolean'), column('valor', 'Valor (R$)', 'money'),
  column('produtos', 'Produtos', 'money'), column('taxa_entrega', 'Entrega', 'money'), column('descontos', 'Descontos', 'money'),
  column('sem_composicao', 'Sem composição', 'money'),
];
const cashColumns = [
  column('saldo_inicial', 'Abertura', 'money'), column('recebimentos', 'Recebido', 'money'), column('estornos', 'Estornos', 'money'),
  column('liquido', 'Líquido', 'money'), column('sangrias', 'Sangrias', 'money'), column('suprimentos', 'Suprimentos', 'money'),
  column('dinheiro_esperado', 'Esperado', 'money'), column('dinheiro_contado', 'Contado', 'money'), column('diferenca', 'Diferença', 'money'),
];
const formatTime = date => DateTime.fromJSDate(new Date(date), { zone: 'America/Sao_Paulo' }).toFormat('dd/MM/yyyy HH:mm');
const mapRows = rows => rows.map(row => ({ ...row, operador: row.usuario_id == null ? 'Sistema / não identificado' : row.usuario_nome || 'Operador #' + row.usuario_id }));
const money = cents => (cents < 0n ? '-' : '') + String((cents < 0n ? -cents : cents) / 100n) + '.' + String((cents < 0n ? -cents : cents) % 100n).padStart(2, '0');
const cents = value => BigInt(String(value).replace('.', ''));
export function closingPdf(data) {
  const { caixa, resumo, movimentos } = data;
  const totals = { saldo_inicial: caixa.saldo_inicial, ...resumo, dinheiro_contado: caixa.dinheiro_contado, diferenca: caixa.diferenca };
  // O gerador usa os metadados de colunas também para formatar os indicadores.
  const metadata = { nome: 'Fechamento de caixa #' + caixa.id,
    descricao: 'Abertura: ' + formatTime(caixa.aberto_em) + ' — ' + (caixa.aberto_por_nome || 'Operador #' + caixa.aberto_por) +
      ' | Fechamento: ' + formatTime(caixa.fechado_em) + ' — ' + (caixa.fechado_por_nome || 'Operador #' + caixa.fechado_por) +
      (caixa.motivo_diferenca ? ' | Justificativa: ' + caixa.motivo_diferenca : '') +
      '. Movimentos agrupados por dia, operador e forma; valores históricos não conciliados aparecem em Sem composição.',
    filtros_config: [], colunas_config: columns, totais_config: cashColumns };
  return generateReportPdf({ metadata, filters: {}, rows: mapRows(movimentos), totals });
}
export function periodPdf(data, filters) {
  let recebimentos = 0n, estornos = 0n, produtos = 0n, taxa = 0n, descontos = 0n, semComposicao = 0n;
  for (const row of data.movimentos) {
    if (!['RECEBIMENTO','ESTORNO'].includes(row.tipo)) continue;
    const sign = row.tipo === 'RECEBIMENTO' ? 1n : -1n;
    if (sign > 0n) recebimentos += cents(row.valor); else estornos += cents(row.valor);
    produtos += sign * cents(row.produtos); taxa += sign * cents(row.taxa_entrega); descontos += sign * cents(row.descontos); semComposicao += sign * cents(row.sem_composicao);
  }
  return generateReportPdf({ metadata: { nome: 'Recebimentos por período e operador',
    descricao: 'Eventos financeiros por data do recebimento ou estorno; abertura, sangrias e suprimentos não são vendas. Produtos, entrega e descontos líquidos.',
    filtros_config: [{ chave: 'data_inicio', rotulo: 'Início', tipo: 'date' }, { chave: 'data_fim', rotulo: 'Fim', tipo: 'date' }],
    colunas_config: columns, totais_config: [...cashColumns, ...columns] },
    filters, rows: mapRows(data.movimentos), totals: { recebimentos: money(recebimentos), estornos: money(estornos), liquido: money(recebimentos-estornos), produtos: money(produtos), taxa_entrega: money(taxa), descontos: money(descontos), sem_composicao: money(semComposicao) } });
}
