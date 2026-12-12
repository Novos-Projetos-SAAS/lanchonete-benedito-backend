import { getDb } from '../database/connection.js';
import { AppError } from '../utils/AppError.js';

const entityMap = {
  categorias: { table: 'categorias_produtos', softDelete: true },
  produtos: { table: 'produtos', softDelete: true },
  'tipos-pao': { table: 'tipos_pao', softDelete: false },
  adicionais: { table: 'adicionais', softDelete: true },
  'metodos-pagamento': { table: 'metodos_pagamento', softDelete: false },
};

export class CatalogRepository {
  constructor(db) { this.db = db; }
  get database() { return this.db ?? getDb(); }
  entity(name) {
    const config = entityMap[name];
    if (!config) throw new AppError('Entidade de catalogo invalida.', 400, 'INVALID_ENTITY');
    return config;
  }

  async list(name, { page = 1, limit = 10, ativo, busca, categoria_id, arquivado } = {}) {
    const { table, softDelete } = this.entity(name);
    const base = this.database({ entity: table });
    if (name === 'produtos') base.leftJoin({ category: 'categorias_produtos' }, 'category.id', 'entity.categoria_id');
    if (softDelete) {
      if (arquivado === true) base.whereNotNull('entity.deletado_em');
      else base.whereNull('entity.deletado_em');
    }
    if (ativo !== undefined) base.where('entity.ativo', ativo);
    if (busca) base.whereILike('entity.nome', `%${busca}%`);
    if (name === 'produtos' && categoria_id !== undefined) base.where('entity.categoria_id', categoria_id);
    const countQuery = base.clone().clearSelect().clearOrder().count('* as total').first();
    const itemsQuery = base.clone().select('entity.*');
    if (name === 'produtos') itemsQuery.select('category.nome as categoria_nome');
    itemsQuery.orderBy([{ column: 'entity.ordem_exibicao', order: 'asc' }, { column: 'entity.id', order: 'asc' }]).limit(limit).offset((page - 1) * limit);
    const [count, items] = await Promise.all([countQuery, itemsQuery]);
    return { items, total: Number(count.total) };
  }

  async find(name, id, trx = this.database, { includeDeleted = false, lock = false } = {}) {
    const { table, softDelete } = this.entity(name);
    const query = trx(table).where({ id });
    if (softDelete && !includeDeleted) query.whereNull('deletado_em');
    if (lock) query.forUpdate();
    return query.first();
  }

  async insert(name, data, trx = this.database) {
    const { table } = this.entity(name);
    const [row] = await trx(table).insert(data).returning('*');
    return row;
  }

  async update(name, id, data, trx = this.database) {
    const { table } = this.entity(name);
    const [row] = await trx(table).where({ id }).update({ ...data, atualizado_em: trx.fn.now() }).returning('*');
    return row;
  }

  async remove(name, id, trx = this.database) {
    const { table, softDelete } = this.entity(name);
    const data = softDelete ? { ativo: false, deletado_em: trx.fn.now(), atualizado_em: trx.fn.now() } : { ativo: false, atualizado_em: trx.fn.now() };
    if (name === 'produtos') data.disponivel_hoje = false;
    const [row] = await trx(table).where({ id }).update(data).returning('*');
    return row;
  }

  async setProductState(id, data, trx = this.database) {
    const [row] = await trx('produtos').where({ id }).whereNull('deletado_em')
      .update({ ...data, atualizado_em: trx.fn.now() }).returning('*');
    return row;
  }

  async restoreProduct(id, trx = this.database) {
    const [row] = await trx('produtos').where({ id }).whereNotNull('deletado_em')
      .update({ deletado_em: null, ativo: false, disponivel_hoje: false, atualizado_em: trx.fn.now() }).returning('*');
    return row;
  }

  async publicMenu(trx = this.database) {
    const categories = await trx('categorias_produtos').where({ ativo: true }).whereNull('deletado_em').orderBy(['ordem_exibicao', 'id']);
    const products = await trx('produtos as p').join('categorias_produtos as c', 'c.id', 'p.categoria_id')
      .where({ 'p.ativo': true, 'p.disponivel_hoje': true, 'c.ativo': true }).whereNull('p.deletado_em').whereNull('c.deletado_em').whereNotNull('p.preco_base')
      .select('p.*', 'c.nome as categoria_nome').orderBy([{ column: 'p.ordem_exibicao', order: 'asc' }, { column: 'p.id', order: 'asc' }]);
    const ids = products.map((p) => p.id);
    if (!ids.length) return { categories, products, breads: [], additionals: [] };
    const [breads, additionals] = await Promise.all([
      this.breadsByProducts(ids, trx).where({ 'pt.ativo': true, 't.ativo': true }).whereNotNull('t.acrescimo')
        .select('pt.produto_id', 't.id', 't.codigo', 't.nome', 't.acrescimo', 't.ativo', 't.ordem_exibicao')
        .orderBy(['t.ordem_exibicao', 't.id']),
      trx('produto_adicionais as pa').join('adicionais as a', 'a.id', 'pa.adicional_id').whereIn('pa.produto_id', ids).where({ 'pa.ativo': true, 'a.ativo': true, 'a.disponivel_hoje': true }).whereNull('a.deletado_em').select('pa.produto_id', 'a.id', 'a.nome', 'a.descricao', 'a.preco', 'pa.max_quantidade_por_item', 'a.ordem_exibicao'),
    ]);
    return { categories, products, breads, additionals };
  }

  breadsByProducts(productIds, trx) {
    return trx('produto_tipos_pao as pt').join('tipos_pao as t', 't.id', 'pt.tipo_pao_id').whereIn('pt.produto_id', productIds);
  }

  async catalogForPricing(productIds, paymentMethodId, trx = this.database) {
    const products = await trx('produtos as p').join('categorias_produtos as c', 'c.id', 'p.categoria_id')
      .whereIn('p.id', productIds).select('p.*', 'c.nome as categoria_nome', 'c.ativo as categoria_ativa', 'c.deletado_em as categoria_deletada_em');
    // Uma transaction do Knex usa um unico client pg; consultas simultaneas no
    // mesmo client serao rejeitadas no pg 9. Mantenha esta leitura sequencial.
    const additionals = await trx('produto_adicionais as pa').join('adicionais as a', 'a.id', 'pa.adicional_id').whereIn('pa.produto_id', productIds).select('pa.produto_id', 'pa.ativo as vinculo_ativo', 'pa.max_quantidade_por_item', 'a.*');
    const paymentMethod = paymentMethodId == null ? null : await trx('metodos_pagamento').where({ id: paymentMethodId, ativo: true }).first();
    const breads = await this.breadsByProducts(productIds, trx)
      .select('pt.produto_id', 'pt.ativo as vinculo_ativo', 't.id', 't.nome', 't.ativo', 't.acrescimo');
    return { products, breads, additionals, paymentMethod };
  }

  async productLinks(productId, trx = this.database) {
    const breads = await this.breadsByProducts([productId], trx)
      .select('pt.tipo_pao_id', 'pt.ativo', 't.codigo', 't.nome', 't.acrescimo')
      .orderBy(['t.ordem_exibicao', 't.id']);
    const additionals = await trx('produto_adicionais as pa')
      .join('adicionais as a', 'a.id', 'pa.adicional_id')
      .where({ 'pa.produto_id': productId })
      .select('pa.adicional_id', 'pa.max_quantidade_por_item', 'pa.ativo', 'a.nome', 'a.preco', 'a.disponivel_hoje', 'a.deletado_em')
      .orderBy([{ column: 'a.ordem_exibicao', order: 'asc' }, { column: 'a.id', order: 'asc' }]);
    return { breads, additionals };
  }
  async replaceBreads(productId, links, trx) {
    await trx('produto_tipos_pao').where({ produto_id: productId }).delete();
    if (links.length) await trx('produto_tipos_pao').insert(links.map(({ tipo_pao_id, ativo }) => ({ produto_id: productId, tipo_pao_id, ativo })));
  }

  async replaceAdditionals(productId, links, trx) {
    await trx('produto_adicionais').where({ produto_id: productId }).delete();
    if (links.length) await trx('produto_adicionais').insert(links.map((item) => ({ produto_id: productId, adicional_id: item.adicional_id, max_quantidade_por_item: item.max_quantidade_por_item, ativo: item.ativo })));
  }
}
