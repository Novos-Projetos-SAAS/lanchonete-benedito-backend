/* global console, process */
import { pathToFileURL } from 'node:url';

const bases = [
  { codigo: 'BEBIDA_VELHO_BARREIRO', nome: 'Velho Barreiro', acrescimo: '0.00', ativo: true },
  { codigo: 'BEBIDA_VODKA', nome: 'Vodka', acrescimo: '0.00', ativo: true },
  { codigo: 'BEBIDA_VINHO', nome: 'Vinho', acrescimo: '0.00', ativo: true },
];
const caipirinhaBases = ['BEBIDA_VELHO_BARREIRO', 'BEBIDA_VODKA'];
const batidaBases = [...caipirinhaBases, 'BEBIDA_VINHO'];

const drinks = [
  { nome: 'Caipirinha de 500 ml', preco_base: '30.00', baseCodes: caipirinhaBases },
  { nome: 'Caipirinha de 700 ml', preco_base: '35.00', baseCodes: caipirinhaBases },
  { nome: 'Caipirinha com Smirnoff de 500 ml', preco_base: '35.00', baseCodes: [] },
  { nome: 'Caipirinha com Smirnoff de 700 ml', preco_base: '40.00', baseCodes: [] },
  { nome: 'Batida com Leite Condensado de 500 ml', preco_base: '35.00', baseCodes: batidaBases },
  { nome: 'Batida com Leite Condensado de 700 ml', preco_base: '40.00', baseCodes: batidaBases },
  { nome: 'Batida com Leite Condensado e Smirnoff de 500 ml', preco_base: '35.00', baseCodes: [] },
  { nome: 'Batida com Leite Condensado e Smirnoff de 700 ml', preco_base: '45.00', baseCodes: [] },
];

export function cadastrarBebidas(db) {
  return db.transaction(async (trx) => {
    await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['benedito:catalogo:bebidas']);
    let category = await trx('categorias_produtos').whereRaw('lower(slug) = ?', ['bebidas']).whereNull('deletado_em').first('id');
    if (!category) {
      [category] = await trx('categorias_produtos').insert({ nome: 'Bebidas', slug: 'bebidas' }).returning('id');
    }

    await trx('tipos_pao').insert(bases).onConflict('codigo').ignore();
    const options = await trx('tipos_pao').whereIn('codigo', bases.map(({ codigo }) => codigo))
      .select('id', 'codigo', 'nome', 'ativo', 'acrescimo');
    const optionsByCode = new Map(options.map((option) => [option.codigo, option]));
    for (const option of bases) {
      const saved = optionsByCode.get(option.codigo);
      if (!saved || !saved.ativo || saved.nome !== option.nome || saved.acrescimo !== option.acrescimo) {
        throw new Error(`Confira o cadastro da opção ${option.nome} antes de continuar.`);
      }
    }

    const registered = [];
    for (const { nome, preco_base, baseCodes } of drinks) {
      const matches = await trx('produtos').where({ categoria_id: category.id }).whereNull('deletado_em')
        .whereRaw('lower(btrim(nome)) = lower(?)', [nome]).select('id', 'nome', 'preco_base', 'tipo', 'ativo', 'disponivel_hoje').limit(2);
      if (matches.length > 1 || (matches[0] && (matches[0].tipo !== 'BEBIDA' || matches[0].preco_base !== preco_base))) {
        throw new Error(`Confira o produto ${nome}. O cadastro existente difere do solicitado.`);
      }

      let [product] = matches;
      if (!product) {
        [product] = await trx('produtos').insert({
          categoria_id: category.id, nome, tipo: 'BEBIDA', preco_base, ativo: true, disponivel_hoje: true,
        }).returning(['id', 'nome', 'preco_base', 'tipo', 'ativo', 'disponivel_hoje']);
      }

      const allowed = baseCodes.map((code) => optionsByCode.get(code));
      const optionIds = allowed.map(({ id }) => id);
      const links = trx('produto_tipos_pao').where({ produto_id: product.id, ativo: true });
      if (optionIds.length) links.whereNotIn('tipo_pao_id', optionIds);
      if (await links.first('tipo_pao_id')) throw new Error(`Confira as opções ativas de ${nome} antes de continuar.`);
      if (optionIds.length) {
        await trx('produto_tipos_pao').insert(optionIds.map((tipo_pao_id) => ({ produto_id: product.id, tipo_pao_id })))
          .onConflict(['produto_id', 'tipo_pao_id']).merge({ ativo: true });
      }
      registered.push({ ...product, bases: allowed.map((option) => option.nome) });
    }
    return registered;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { getDb, closeDb } = await import('../src/database/connection.js');
  try {
    const registered = await cadastrarBebidas(getDb());
    console.log(JSON.stringify(registered, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
