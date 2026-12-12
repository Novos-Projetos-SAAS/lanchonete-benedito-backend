import { getDb } from '../database/connection.js';
import { TabRepository } from './tabRepository.js';

export class CashRepository extends TabRepository {
  get database() { return this.db ?? getDb(); }
  lock(trx) { return trx.raw('SELECT public.fn_caixa_lock()'); }
  current(trx = this.database) { return trx('caixas').where({ status: 'ABERTO' }).first(); }
  shiftQuery(db) {
    return db('caixas as c')
      .leftJoin('usuarios as a', 'a.id', 'c.aberto_por')
      .leftJoin('usuarios as f', 'f.id', 'c.fechado_por')
      .select('c.*', 'a.nome as aberto_por_nome', 'f.nome as fechado_por_nome');
  }
  shift(id, trx = this.database) { return this.shiftQuery(trx).where('c.id', id).first(); }
  shifts(filters) {
    const query = this.shiftQuery(this.database);
    if (filters.status) query.where('c.status', filters.status);
    return this.paginate(query, filters, [{ column: 'c.id', order: 'desc' }]);
  }
  movements(id, filters) {
    const db = this.database;
    // O valor do movimento é imutável. Só detalhar o pedido se os valores
    // registrados conferem e o pedido não pode mais ser editado pelo sistema.
    const reconciled = "p.status_pagamento IN ('PAGO', 'ESTORNADO') AND p.total = m.valor AND p.subtotal + p.taxa_entrega - p.desconto = m.valor";
    const query = db('caixa_movimentos as m').leftJoin('usuarios as u', 'u.id', 'm.usuario_id')
      .leftJoin('pedidos as p', 'p.id', 'm.pedido_id')
      .where('m.caixa_id', id).select('m.*', 'u.nome as usuario_nome',
        ...['subtotal', 'taxa_entrega', 'desconto'].map(column => db.raw(`CASE WHEN ${reconciled} THEN p.?? ELSE NULL END AS ??`, [column, 'pedido_' + column])));
    return this.paginate(query, filters, [{ column: 'm.id', order: 'desc' }]);
  }
  async summary(id, trx) {
    const shift = await this.shift(id, trx);
    if (!shift) return null;
    const grouped = await trx('caixa_movimentos').where({ caixa_id: id }).select('tipo', 'origem', 'metodo').sum('valor as valor').count('* as quantidade').groupBy('tipo', 'origem', 'metodo').orderBy(['tipo', 'origem', 'metodo']);
    return { caixa: shift, grupos: grouped };
  }
  report(filters) {
    const db = this.database;
    const query = db('caixa_movimentos')
      .whereRaw("criado_em >= (?::date::timestamp AT TIME ZONE 'America/Sao_Paulo') AND criado_em < ((?::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')", [filters.data_inicio, filters.data_fim])
      .select(db.raw("(criado_em AT TIME ZONE 'America/Sao_Paulo')::date::text AS dia"), 'tipo', 'origem', 'metodo', db.raw('caixa_id IS NOT NULL AS vinculado'))
      .sum('valor as valor').count('* as quantidade')
      // groupBy(raw, ...) trata o primeiro argumento como groupByRaw e ignora os demais.
      .groupByRaw("(criado_em AT TIME ZONE 'America/Sao_Paulo')::date::text, tipo, origem, metodo, caixa_id IS NOT NULL")
      .orderBy(['dia', 'tipo', 'origem', 'metodo', 'vinculado']);
    return query;
  }
}
