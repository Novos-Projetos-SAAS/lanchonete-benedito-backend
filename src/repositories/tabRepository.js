import { getDb } from '../database/connection.js';
import { firstPrintKey, kitchenPrintState } from '../printing/kitchenPrintState.js';

export const ACTIVE_TAB_STATUSES = Object.freeze(['ABERTA', 'AGUARDANDO_PAGAMENTO']);
const matchText = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

export class TabRepository {
  constructor(db) { this.db = db; }
  get database() { return this.db ?? getDb(); }

  table(id, trx = this.database, lock = false) {
    const query = trx('mesas').where({ id });
    return (lock ? query.forUpdate() : query).first();
  }

  activeOnTable(id, trx = this.database) {
    return trx('comandas').where({ mesa_id: id }).whereIn('status', ACTIVE_TAB_STATUSES).first('id', 'status');
  }

  async insertTable(data, trx) {
    const [row] = await trx('mesas').insert(data).returning('*');
    return row;
  }

  async updateTable(id, data, trx) {
    const [row] = await trx('mesas').where({ id }).update({ ...data, atualizado_em: trx.fn.now() }).returning('*');
    return row;
  }

  async paginate(query, { page, limit }, order) {
    const [{ total }] = await query.clone().clearSelect().clearOrder().count('* as total');
    const items = await query.orderBy(order).limit(limit).offset((page - 1) * limit);
    return { items, total: Number(total) };
  }

  listTables(filters, includeTabTotal = false) {
    const db = this.database;
    const active = db('comandas').whereIn('status', ACTIVE_TAB_STATUSES).select('id', 'mesa_id', 'status');
    if (includeTabTotal) active.select('total');
    active.as('c');
    const query = db('mesas as m').leftJoin(active, 'm.id', 'c.mesa_id').select('m.*', 'c.id as comanda_id',
      db.raw("CASE WHEN NOT m.ativo THEN 'INATIVA' WHEN c.status = 'AGUARDANDO_PAGAMENTO' THEN 'FECHANDO' WHEN c.id IS NOT NULL THEN 'OCUPADA' ELSE 'LIVRE' END AS situacao"));
    if (includeTabTotal) query.select('c.total as comanda_total');
    if (filters.situacao === 'INATIVA') query.where('m.ativo', false);
    if (filters.situacao === 'LIVRE') query.where('m.ativo', true).whereNull('c.id');
    if (filters.situacao === 'OCUPADA') query.where('m.ativo', true).where('c.status', 'ABERTA');
    if (filters.situacao === 'FECHANDO') query.where('m.ativo', true).where('c.status', 'AGUARDANDO_PAGAMENTO');
    if (filters.busca) {
      const pattern = matchText(filters.busca);
      query.where((search) => search.whereILike('m.numero', pattern).orWhereILike('m.nome', pattern));
    }
    return this.paginate(query, filters, [{ column: 'm.numero', order: 'asc' }, { column: 'm.id', order: 'asc' }]);
  }

  tab(id, trx = this.database, lock = false) {
    const query = trx('comandas').where({ id });
    return (lock ? query.forUpdate() : query).first();
  }

  detail(id, trx = this.database) {
    return trx('comandas as c').leftJoin('mesas as m', 'm.id', 'c.mesa_id').leftJoin('comandas_estornos as e', 'e.comanda_id', 'c.id').where('c.id', id).first('c.*', 'm.numero as mesa_numero', 'm.nome as mesa_nome', 'e.estornado_em');
  }

  listTabs(filters) {
    const query = this.database('comandas as c').leftJoin('mesas as m', 'm.id', 'c.mesa_id').leftJoin('comandas_estornos as e', 'e.comanda_id', 'c.id').select('c.*', 'm.numero as mesa_numero', 'm.nome as mesa_nome', 'e.estornado_em');
    if (filters.status) query.where('c.status', filters.status);
    if (filters.mesa_id) query.where('c.mesa_id', filters.mesa_id);
    if (filters.busca) {
      const pattern = matchText(filters.busca);
      const id = /^#?([1-9]\d{0,18})$/.exec(filters.busca)?.[1];
      query.where((search) => {
        search.whereILike('m.numero', pattern);
        if (id) search.orWhereRaw('c.id::text = ?', [id]);
      });
    }
    return this.paginate(query, filters, [{ column: 'c.aberto_em', order: 'desc' }, { column: 'c.id', order: 'desc' }]);
  }

  async insertTab(data, trx) {
    const [row] = await trx('comandas').insert(data).returning('*');
    return row;
  }

  async updateTab(current, patch, trx) {
    const [row] = await trx('comandas').where({ id: current.id, versao: current.versao })
      .update({ ...patch, versao: current.versao + 1, atualizado_em: trx.fn.now() }).returning('*');
    return row;
  }

  addHistory(data, trx) { return trx('comandas_historico').insert(data); }

  async withKitchenPrintState(orders) {
    if (!orders.length) return orders;
    const jobs = await this.database('impressoes').whereIn('dedup_key', orders.map((order) => firstPrintKey(order.id)))
      .select('pedido_id', 'status', 'resultado');
    const byOrder = new Map(jobs.map((job) => [String(job.pedido_id), job]));
    return orders.map(({ impressao_cozinha_dispensada_em, ...order }) => ({
      ...order,
      impressao_cozinha: kitchenPrintState({ impressao_cozinha_dispensada_em }, byOrder.get(String(order.id))),
    }));
  }

  async kitchen(filters) {
    const db = this.database;
    const query = db('pedidos as p').join('comandas as c', 'c.id', 'p.comanda_id').leftJoin('mesas as m', 'm.id', 'c.mesa_id')
      .whereIn('p.status', ['PENDENTE', 'EM_PREPARO', 'PRONTO_PARA_RETIRADA'])
      .where('c.status', 'ABERTA')
      .select('p.id', 'p.comanda_id', 'p.status', 'p.versao', 'p.criado_em', 'p.observacoes', 'p.impressao_cozinha_dispensada_em', 'c.versao as comanda_versao', 'm.numero as mesa_numero');
    if (filters.status) query.where('p.status', filters.status);
    const result = await this.paginate(query, filters, [{ column: 'p.criado_em', order: 'asc' }, { column: 'p.id', order: 'asc' }]);
    if (!result.items.length) return result;
    const items = await db('itens_pedido').whereIn('pedido_id', result.items.map((row) => row.id)).select('id', 'pedido_id', 'produto_nome_snapshot', 'segundo_sabor_nome_snapshot', 'categoria_nome_snapshot', 'tipo_produto_snapshot', 'tipo_pao_nome_snapshot', 'quantidade', 'observacoes').orderBy('id');
    const extras = items.length ? await db('itens_pedido_adicionais').whereIn('item_pedido_id', items.map((row) => row.id)).select('id', 'item_pedido_id', 'nome_snapshot', 'quantidade_por_unidade').orderBy('id') : [];
    const orders = await this.withKitchenPrintState(result.items);
    return { ...result, items: orders.map((row) => ({ ...row, itens: items.filter((item) => String(item.pedido_id) === String(row.id)).map((item) => ({ ...item, adicionais: extras.filter((extra) => String(extra.item_pedido_id) === String(item.id)) })) })) };
  }

  hasActiveOrders(id, trx) {
    return trx('pedidos').where({ comanda_id: id }).whereNot('status', 'CANCELADO').first('id');
  }

  async listOrders(id, filters) {
    const result = await this.paginate(this.database('pedidos').where({ comanda_id: id })
      .select('id', 'comanda_id', 'status', 'status_pagamento', 'subtotal', 'total', 'versao', 'criado_em', 'observacoes', 'impressao_cozinha_dispensada_em'),
    filters, [{ column: 'id', order: 'desc' }]);
    return { ...result, items: await this.withKitchenPrintState(result.items) };
  }

  async totalFromOrders(id, trx) {
    const [row] = await trx('pedidos').where({ comanda_id: id }).whereNot('status', 'CANCELADO').sum('total as total');
    return row.total ?? '0.00';
  }

  history(id, filters) {
    return this.paginate(this.database('comandas_historico').where({ comanda_id: id }).select('*'), filters, [{ column: 'id', order: 'desc' }]);
  }
}
