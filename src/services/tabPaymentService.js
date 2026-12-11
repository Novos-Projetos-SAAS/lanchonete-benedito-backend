import { TabRepository } from '../repositories/tabRepository.js';
import { tabService } from './tabService.js';
import { addCents, centsToDecimal, decimalToCents } from '../utils/money.js';
import { stableHash } from '../utils/crypto.js';
import { AppError } from '../utils/AppError.js';

export const LOCAL_PAYMENT_CODES = Object.freeze(['PIX', 'DINHEIRO', 'CREDITO', 'DEBITO']);

export function reconcilePayments(total, payments, methods) {
  const target = decimalToCents(total);
  if (!target || !payments.length || payments.length > 20) throw new AppError('Informe recebimentos para uma comanda com saldo positivo.', 422, 'TAB_PAYMENT_INVALID');
  const rows = payments.map((payment) => {
    const method = methods.find((entry) => String(entry.id) === String(payment.metodo_pagamento_id) && entry.ativo && LOCAL_PAYMENT_CODES.includes(entry.codigo));
    if (!method) throw new AppError('Forma de pagamento indisponivel.', 422, 'TAB_PAYMENT_METHOD_INVALID');
    const amount = decimalToCents(payment.valor);
    const tendered = payment.valor_entregue == null ? amount : decimalToCents(payment.valor_entregue);
    if (!amount || tendered < amount || (method.codigo !== 'DINHEIRO' && tendered !== amount)) throw new AppError('Valor recebido ou troco invalido.', 422, 'TAB_PAYMENT_AMOUNT_INVALID');
    return { metodo_pagamento_id: method.id, metodo_codigo_snapshot: method.codigo, metodo_nome_snapshot: method.nome, valor: centsToDecimal(amount), valor_entregue: centsToDecimal(tendered), troco: centsToDecimal(tendered - amount) };
  });
  if (addCents(...rows.map((row) => decimalToCents(row.valor))) !== target) throw new AppError('A soma dos pagamentos deve ser igual ao total da comanda.', 422, 'TAB_PAYMENT_MISMATCH');
  return rows;
}

function requireTab(tab, version, state) {
  if (!tab) throw new AppError('Comanda nao encontrada.', 404, 'TAB_NOT_FOUND');
  if (tab.versao !== version) throw new AppError('Comanda alterada. Atualize a tela.', 409, 'TAB_VERSION_CONFLICT');
  if (tab.status !== state) throw new AppError('Estado da comanda nao permite esta operacao.', 409, 'TAB_PAYMENT_STATE');
}

export class TabPaymentService {
  constructor({ tabs = new TabRepository(), audit = tabService } = {}) { Object.assign(this, { tabs, audit }); }

  async verifyConsumption(tab, trx) {
    const pending = await trx('pedidos').where({ comanda_id: tab.id }).whereNotIn('status', ['ENTREGUE', 'CANCELADO']).first('id');
    if (pending) throw new AppError('Finalize a producao e confirme o servico dos pedidos antes de solicitar a conta.', 409, 'TAB_ORDERS_PENDING');
    const total = decimalToCents(await this.tabs.totalFromOrders(tab.id, trx));
    if (!total || total !== decimalToCents(tab.total)) throw new AppError('Consumo zerado ou divergente. Confira a comanda.', 409, 'TAB_TOTAL_MISMATCH');
  }

  request(id, input, context) {
    return this.tabs.database.transaction(async (trx) => {
      const tab = await this.tabs.tab(id, trx, true);
      requireTab(tab, input.versao, 'ABERTA');
      await this.verifyConsumption(tab, trx);
      const updated = await this.tabs.updateTab(tab, { status: 'AGUARDANDO_PAGAMENTO' }, trx);
      if (!updated) throw new AppError('Comanda alterada.', 409, 'TAB_VERSION_CONFLICT');
      await this.audit.record(trx, context, 'comanda', id, 'SOLICITAR_CONTA', { total: tab.total });
      return this.tabs.detail(id, trx);
    });
  }

  reopen(id, input, context) {
    return this.tabs.database.transaction(async (trx) => {
      const tab = await this.tabs.tab(id, trx, true);
      requireTab(tab, input.versao, 'AGUARDANDO_PAGAMENTO');
      if (await trx('comandas_fechamentos').where({ comanda_id: id }).first()) throw new AppError('Comanda possui recebimento.', 409, 'TAB_ALREADY_PAID');
      const updated = await this.tabs.updateTab(tab, { status: 'ABERTA' }, trx);
      if (!updated) throw new AppError('Comanda alterada.', 409, 'TAB_VERSION_CONFLICT');
      await this.audit.record(trx, context, 'comanda', id, 'REABRIR', { motivo: input.motivo });
      return this.tabs.detail(id, trx);
    });
  }

  async receipt(id, trx = this.tabs.database) {
    const closing = await trx('comandas_fechamentos').where({ comanda_id: id }).first('comanda_id', 'usuario_id', 'total', 'mesa_numero_snapshot', 'recebido_em');
    if (!closing) return null;
    const pagamentos = await trx('comandas_pagamentos').where({ comanda_id: id }).orderBy('id').select('id', 'metodo_pagamento_id', 'metodo_codigo_snapshot', 'metodo_nome_snapshot', 'valor', 'valor_entregue', 'troco');
    return { ...closing, pagamentos };
  }

  close(id, input, context) {
    return this.tabs.database.transaction(async (trx) => {
      const tab = await this.tabs.tab(id, trx, true);
      if (!tab) throw new AppError('Comanda nao encontrada.', 404, 'TAB_NOT_FOUND');
      const hash = stableHash({ usuario_id: String(context.user.id), versao: input.versao, pagamentos: input.pagamentos });
      const previous = await trx('comandas_fechamentos').where({ comanda_id: id }).first();
      if (previous) {
        if (previous.chave !== input.chave || previous.payload_hash !== hash) throw new AppError('Comanda ja recebida. Consulte o comprovante.', 409, 'TAB_ALREADY_PAID');
        return { ...await this.receipt(id, trx), idempotent_replay: true };
      }
      requireTab(tab, input.versao, 'AGUARDANDO_PAGAMENTO');
      await this.verifyConsumption(tab, trx);
      const ids = [...new Set(input.pagamentos.map((row) => row.metodo_pagamento_id))];
      const methods = await trx('metodos_pagamento').whereIn('id', ids).orderBy('id').forShare();
      const rows = reconcilePayments(tab.total, input.pagamentos, methods);
      const mesa = tab.mesa_id == null ? null : await trx('mesas').where({ id: tab.mesa_id }).first('numero');
      const [closing] = await trx('comandas_fechamentos').insert({ comanda_id: id, chave: input.chave, payload_hash: hash, usuario_id: context.user.id, total: tab.total, mesa_numero_snapshot: mesa?.numero ?? null }).onConflict('chave').ignore().returning('comanda_id');
      if (!closing) throw new AppError('Chave de recebimento ja utilizada.', 409, 'TAB_PAYMENT_KEY_CONFLICT');
      await trx('comandas_pagamentos').insert(rows.map((row) => ({ ...row, comanda_id: id })));
      const updated = await this.tabs.updateTab(tab, { status: 'PAGA', fechado_por_usuario_id: context.user.id, fechado_em: trx.fn.now() }, trx);
      if (!updated) throw new AppError('Comanda alterada.', 409, 'TAB_VERSION_CONFLICT');
      await this.audit.record(trx, context, 'comanda', id, 'FECHAR', { total: tab.total, pagamentos: rows.map(({ metodo_codigo_snapshot, valor, troco }) => ({ metodo_codigo_snapshot, valor, troco })) });
      return this.receipt(id, trx);
    });
  }

  async statement(id) {
    return this.tabs.database.transaction(async (trx) => {
      const locked = await this.tabs.tab(id, trx, true);
      if (!locked) throw new AppError('Comanda nao encontrada.', 404, 'TAB_NOT_FOUND');
      const comanda = await this.tabs.detail(id, trx);
      const pedidos = await trx('pedidos').where({ comanda_id: id }).whereNot('status', 'CANCELADO').select('id', 'status', 'total', 'criado_em').orderBy('id');
      const items = pedidos.length ? await trx('itens_pedido').whereIn('pedido_id', pedidos.map((p) => p.id)).select('id', 'pedido_id', 'produto_nome_snapshot', 'tipo_pao_nome_snapshot', 'quantidade', 'subtotal', 'observacoes').orderBy('id') : [];
      const extras = items.length ? await trx('itens_pedido_adicionais').whereIn('item_pedido_id', items.map((i) => i.id)).select('id', 'item_pedido_id', 'nome_snapshot', 'quantidade_por_unidade').orderBy('id') : [];
      return { comanda, pedidos: pedidos.map((p) => ({ ...p, itens: items.filter((i) => String(i.pedido_id) === String(p.id)).map((i) => ({ ...i, adicionais: extras.filter((e) => String(e.item_pedido_id) === String(i.id)) })) })), fechamento: await this.receipt(id, trx) };
    });
  }

  methods() { return this.tabs.database('metodos_pagamento').where({ ativo: true }).whereIn('codigo', LOCAL_PAYMENT_CODES).select('id', 'codigo', 'nome').orderBy('ordem_exibicao').orderBy('id'); }
}

export const tabPaymentService = new TabPaymentService();
