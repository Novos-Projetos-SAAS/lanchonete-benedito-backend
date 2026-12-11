import { getDb } from '../database/connection.js';
import { TabRepository } from './tabRepository.js';

export class CashRepository extends TabRepository {
  get database() { return this.db ?? getDb(); }
  lock(trx) { return trx.raw('SELECT public.fn_caixa_lock()'); }
  current(trx = this.database) { return trx('caixas').where({ status: 'ABERTO' }).first(); }
  shift(id, trx = this.database) { return trx('caixas').where({ id }).first(); }
  shifts(filters) {
    const query = this.database('caixas');
    if (filters.status) query.where({ status: filters.status });
    return this.paginate(query, filters, [{ column: 'id', order: 'desc' }]);
  }
  movements(id, filters) {
    return this.paginate(this.database('caixa_movimentos').where({ caixa_id: id }), filters, [{ column: 'id', order: 'desc' }]);
  }
  async summary(id, trx) {
    const shift = await this.shift(id, trx);
    if (!shift) return null;
    const grouped = await trx('caixa_movimentos').where({ caixa_id: id }).select('tipo', 'origem', 'metodo').sum('valor as valor').count('* as quantidade').groupBy('tipo', 'origem', 'metodo').orderBy(['tipo', 'origem', 'metodo']);
    return { caixa: shift, grupos: grouped };
  }
  report(filters) {
    const db = this.database;
    const day = db.raw("(criado_em AT TIME ZONE 'America/Sao_Paulo')::date::text");
    const query = db('caixa_movimentos')
      .whereRaw("criado_em >= (?::date::timestamp AT TIME ZONE 'America/Sao_Paulo') AND criado_em < ((?::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')", [filters.data_inicio, filters.data_fim])
      .select(db.raw("(criado_em AT TIME ZONE 'America/Sao_Paulo')::date::text AS dia"), 'tipo', 'origem', 'metodo', db.raw('caixa_id IS NOT NULL AS vinculado'))
      .sum('valor as valor').count('* as quantidade').groupBy(day, 'tipo', 'origem', 'metodo', db.raw('caixa_id IS NOT NULL')).orderBy(['dia', 'tipo', 'origem', 'metodo']);
    return query;
  }
}
