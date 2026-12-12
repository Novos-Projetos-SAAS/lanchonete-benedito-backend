import { CashRepository } from '../repositories/cashRepository.js';
import { auditService } from './auditService.js';
import { AppError } from '../utils/AppError.js';
import { decimalToCents, centsToDecimal, MAX_MONEY_CENTS } from '../utils/money.js';

const signedMoney = (cents) => {
  if (!Number.isSafeInteger(cents) || Math.abs(cents) > MAX_MONEY_CENTS) throw new AppError('Valor do caixa excede limite.', 422, 'CASH_LIMIT');
  return (cents < 0 ? '-' : '') + centsToDecimal(Math.abs(cents));
};
export function summarizeCash(shift, groups) {
  let expected = decimalToCents(shift.saldo_inicial);
  let received = 0, refunded = 0, withdrawal = 0, supply = 0;
  for (const row of groups) {
    const amount = decimalToCents(row.valor);
    if (row.tipo === 'RECEBIMENTO') received += amount;
    if (row.tipo === 'ESTORNO') refunded += amount;
    if (row.tipo === 'SANGRIA') withdrawal += amount;
    if (row.tipo === 'SUPRIMENTO') supply += amount;
    if (row.metodo === 'DINHEIRO' && row.origem !== 'INFINITEPAY') expected += ['SANGRIA','ESTORNO'].includes(row.tipo) ? -amount : amount;
  }
  return { dinheiro_esperado: signedMoney(expected), recebimentos: signedMoney(received), estornos: signedMoney(refunded), sangrias: signedMoney(withdrawal), suprimentos: signedMoney(supply), liquido: signedMoney(received - refunded) };
}
const missing = () => new AppError('Caixa nao encontrado.', 404, 'CASH_NOT_FOUND');
const conflict = () => new AppError('Caixa fechado ou alterado. Atualize a tela.', 409, 'CASH_CONFLICT');
export class CashService {
  constructor({ repo = new CashRepository(), audit = auditService } = {}) { Object.assign(this, { repo, audit }); }
  transaction(work) { return this.repo.database.transaction(async (trx) => { await this.repo.lock(trx); return work(trx); }); }
  record(trx, context, id, action, payload) {
    return this.audit.registrar({ trx, usuarioId: context.user.id, recursoTipo: 'caixa', recursoId: id, acao: 'CAIXA.' + action, descricao: action, metodo: context.method, endpoint: context.endpoint, requestId: context.requestId, payload });
  }
  async summary(id, trx) {
    const data = await this.repo.summary(id, trx);
    if (!data) throw missing();
    // A versao da linha muda apenas no fechamento; cada movimento imutavel
    // aumenta esta revisao, inclusive recebimentos de pedidos e comandas.
    const revisao_movimentos = data.grupos.reduce((sum, row) => sum + Number(row.quantidade), 0);
    return { ...data, revisao_movimentos, resumo: summarizeCash(data.caixa, data.grupos) };
  }
  current() { return this.transaction(async (trx) => { const row = await this.repo.current(trx); return row ? this.summary(row.id, trx) : null; }); }
  detail(id) { return this.transaction((trx) => this.summary(id, trx)); }
  list(filters) { return this.repo.shifts(filters); }
  async movements(id, filters) { if (!await this.repo.shift(id)) throw missing(); return this.repo.movements(id, filters); }
  report(filters) { return this.repo.report(filters); }
  consolidated(filters) {
    return this.transaction(async trx => {
      const movimentos = await this.repo.detailedReport(filters, trx);
      const fechamentos = await this.repo.closedForPeriod(filters, trx);
      if (movimentos.length > 5000 || fechamentos.length > 5000) throw new AppError('Relatorio muito extenso. Reduza o periodo.', 422, 'CASH_REPORT_LIMIT');
      return { movimentos, fechamentos };
    });
  }
  closedReport(id) {
    return this.transaction(async trx => {
      const data = await this.summary(id, trx);
      if (data.caixa.status !== 'FECHADO') throw new AppError('Relatorio final disponivel apenas para caixa fechado.', 409, 'CASH_NOT_CLOSED');
      const movimentos = await this.repo.detailedReport(null, trx, id);
      if (movimentos.length > 5000) throw new AppError('Relatorio muito extenso. Consulte os movimentos paginados.', 422, 'CASH_REPORT_LIMIT');
      return { ...data, movimentos };
    });
  }
  open(input, context) {
    return this.transaction(async (trx) => {
      const amount = centsToDecimal(decimalToCents(input.saldo_inicial));
      const existing = await trx('caixas').where({ chave: input.chave }).first();
      if (existing) {
        if (String(existing.aberto_por) !== String(context.user.id) || existing.saldo_inicial !== amount) throw conflict();
        return this.summary(existing.id, trx);
      }
      if (await this.repo.current(trx)) throw new AppError('Ja existe caixa aberto.', 409, 'CASH_ALREADY_OPEN');
      const [row] = await trx('caixas').insert({ chave: input.chave, saldo_inicial: amount, aberto_por: context.user.id }).returning('*');
      await this.record(trx, context, row.id, 'ABRIR', { saldo_inicial: amount });
      return this.summary(row.id, trx);
    });
  }
  move(id, input, context) {
    return this.transaction(async (trx) => {
      const key = 'manual:' + input.chave;
      const amount = centsToDecimal(decimalToCents(input.valor));
      if (amount === '0.00') throw new AppError('Informe valor positivo.', 422, 'CASH_AMOUNT');
      const previous = await trx('caixa_movimentos').where({ chave: key }).first();
      if (previous) {
        if (String(previous.caixa_id) !== id || previous.valor !== amount || previous.tipo !== input.tipo || previous.motivo !== input.motivo || String(previous.usuario_id) !== String(context.user.id)) throw conflict();
        return this.summary(id, trx);
      }
      const data = await this.summary(id, trx);
      if (data.caixa.status !== 'ABERTO' || data.caixa.versao !== input.versao || data.revisao_movimentos !== input.revisao_movimentos) throw conflict();
      if (input.tipo === 'SANGRIA' && Number(data.resumo.dinheiro_esperado) < Number(amount)) throw new AppError('Saldo esperado insuficiente para sangria.', 409, 'CASH_INSUFFICIENT');
      await trx('caixa_movimentos').insert({ caixa_id: id, chave: key, tipo: input.tipo, origem: 'CAIXA', usuario_id: context.user.id, metodo: 'DINHEIRO', valor: amount, motivo: input.motivo });
      await this.record(trx, context, id, input.tipo, { valor: amount, motivo: input.motivo });
      return this.summary(id, trx);
    });
  }
  close(id, input, context) {
    return this.transaction(async (trx) => {
      const data = await this.summary(id, trx);
      const counted = decimalToCents(input.dinheiro_contado);
      const expected = Number(data.resumo.dinheiro_esperado.replace('.', ''));
      const difference = counted - expected;
      if (data.caixa.status !== 'ABERTO' || data.caixa.versao !== input.versao || data.revisao_movimentos !== input.revisao_movimentos || data.resumo.dinheiro_esperado !== input.dinheiro_esperado) throw conflict();
      if (difference !== 0 && !input.motivo_diferenca) throw new AppError('Justifique a divergencia de caixa.', 422, 'CASH_DIFFERENCE_REASON');
      const patch = { status: 'FECHADO', versao: data.caixa.versao + 1, fechado_por: context.user.id, fechado_em: trx.fn.now(), dinheiro_esperado: data.resumo.dinheiro_esperado, dinheiro_contado: centsToDecimal(counted), diferenca: signedMoney(difference), motivo_diferenca: input.motivo_diferenca ?? null };
      await trx('caixas').where({ id, status: 'ABERTO', versao: input.versao }).update(patch);
      await this.record(trx, context, id, 'FECHAR', { dinheiro_esperado: patch.dinheiro_esperado, dinheiro_contado: patch.dinheiro_contado, diferenca: patch.diferenca, motivo: patch.motivo_diferenca });
      return this.summary(id, trx);
    });
  }
}
export const cashService = new CashService();
