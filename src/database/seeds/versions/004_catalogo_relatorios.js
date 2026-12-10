import { REPORT_CATALOG } from '../../../config/reportCatalog.js';

export async function apply(trx) {
  const reports = REPORT_CATALOG.map((report) => ({
    ...report,
    filtros_config: JSON.stringify(report.filtros_config),
    colunas_config: JSON.stringify(report.colunas_config),
    limite_linhas: 2000,
    ativo: true,
  }));

  await trx('catalogo_relatorios').insert(reports).onConflict('codigo').ignore();
}
