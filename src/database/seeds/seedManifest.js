import { readFile } from 'node:fs/promises';
import { matchesSeedChecksum, seedChecksums } from './seedChecksum.js';

export const BEVERAGE_IMAGES_SEED = '007_imagens_bebidas_castro_pires.js';

export const seedFiles = Object.freeze([
  '001_acessos_permissoes.js',
  '002_pagamentos.js',
  '003_configuracoes_loja.js',
  '004_catalogo_relatorios.js',
  '005_admin_inicial.js',
  '006_imagens_cardapio_castro_pires.js',
  BEVERAGE_IMAGES_SEED,
  '007_atendimento_permissoes.js',
  '008_comandas_pedidos_permissoes.js',
  '009_comandas_producao_permissoes.js',
  '010_comandas_financeiro_permissoes.js',
  '011_caixa_permissoes.js',
  '012_garcom.js',
]);

export async function loadSeedDescriptors(baseUrl = new URL('./versions/', import.meta.url)) {
  return Promise.all(seedFiles.map(async (file) => {
    const url = new URL(file, baseUrl);
    const source = await readFile(url);
    return { file, url, ...seedChecksums(source) };
  }));
}

export function classifySeed(descriptor, applied) {
  const row = applied.find((item) => item.nome_arquivo === descriptor.file);
  if (!row) return 'PENDENTE';
  return matchesSeedChecksum(descriptor, row.checksum_sha256) ? 'APLICADO' : 'ALTERADO';
}
