import { describe, expect, it } from 'vitest';
import { pendingHomologacaoSeeds, resolveHomologacaoUrl, safeHomologacaoDiagnostic } from '../../scripts/homologacaoConfig.mjs';
import { BEVERAGE_IMAGES_SEED, loadSeedDescriptors } from '../../src/database/seeds/seedManifest.js';

const host = 'ep-rapid-heart-b6j98wfb.c-2.sa-east-1.aws.neon.tech';
const testUrl = 'postgresql://neondb_owner:fixture@' + host + '/neondb';

describe('configuracao de homologacao manual', () => {
  it('aceita o prefixo exato anterior ao Garcom e rejeita lacunas ou checksum alterado', async () => {
    const descriptors = await loadSeedDescriptors();
    const applied = descriptors.map(({ file, checksum }) => ({ nome_arquivo: file, checksum_sha256: checksum }));
    expect(pendingHomologacaoSeeds(descriptors, applied)).toEqual([]);
    expect(pendingHomologacaoSeeds(descriptors, applied.slice(0, -1)).map(({ file }) => file)).toEqual(['012_garcom.js']);
    const withoutBeverages = applied.filter(({ nome_arquivo }) => nome_arquivo !== BEVERAGE_IMAGES_SEED);
    expect(pendingHomologacaoSeeds(descriptors, withoutBeverages.slice(0, -1)).map(({ file }) => file))
      .toEqual([BEVERAGE_IMAGES_SEED, '012_garcom.js']);
    expect(() => pendingHomologacaoSeeds(descriptors, applied.slice(0, -2))).toThrow('Historico de seeds incompleto');
    expect(() => pendingHomologacaoSeeds(descriptors, applied.slice(1))).toThrow('Historico de seeds divergente');
    expect(() => pendingHomologacaoSeeds(descriptors, [{ ...applied[0], checksum_sha256: '0'.repeat(64) }, ...applied.slice(1, -1)])).toThrow('Historico de seeds divergente');
  });
  it('seleciona exclusivamente DATABASE_URL_TEST e exige TLS', () => {
    expect(resolveHomologacaoUrl('DATABASE_URL=postgresql://prod:fixture@prod.example.invalid/prod\nDATABASE_TEST_URL=postgresql://ci:fixture@ci.example.invalid/ci\nDATABASE_URL_TEST=' + testUrl + '?sslmode=disable&options=unsafe')).toBe(testUrl + '?sslmode=verify-full');
  });
  it('nao utiliza URL de producao ou de integracao como fallback', () => {
    expect(() => resolveHomologacaoUrl('DATABASE_URL=' + testUrl)).toThrow('DATABASE_URL_TEST');
    expect(() => resolveHomologacaoUrl('DATABASE_TEST_URL=' + testUrl + '\nDATABASE_URL_TEST=')).toThrow('DATABASE_URL_TEST');
  });
  it('normaliza o pooler autorizado para o endpoint direto', () => {
    expect(resolveHomologacaoUrl('DATABASE_URL_TEST=' + testUrl.replace(host, host.replace('.c-2', '-pooler.c-2')))).toBe(testUrl + '?sslmode=verify-full');
  });
  it('nao imprime a URL nem a senha ao diagnosticar erros', () => {
    const error = Object.assign(new Error(testUrl), { code: '28P01' });
    expect(safeHomologacaoDiagnostic(error, 'conexao')).toContain('recusou');
    expect(safeHomologacaoDiagnostic(error, 'conexao')).not.toContain('fixture');
    expect(safeHomologacaoDiagnostic(new Error(testUrl), 'conexao')).not.toContain(testUrl);
  });
  it.each([
    'postgresql://neondb_owner:fixture@prod.example.invalid/neondb',
    testUrl.replace('/neondb', '/other'),
    testUrl.replace(host, 'ep-outro-pooler.c-2.sa-east-1.aws.neon.tech'),
    testUrl.replace('neondb_owner', 'other'),
    testUrl.replace(host, host + ':5433'),
  ])('recusa destino diferente do Neon autorizado (%s)', value => {
    expect(() => resolveHomologacaoUrl('DATABASE_URL_TEST=' + value)).toThrow('Destino recusado');
  });
});
