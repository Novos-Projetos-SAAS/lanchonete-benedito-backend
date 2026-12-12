import { describe, expect, it } from 'vitest';
import { resolveHomologacaoUrl, safeHomologacaoDiagnostic } from '../../scripts/homologacaoConfig.mjs';

const host = 'ep-rapid-heart-b6j98wfb.c-2.sa-east-1.aws.neon.tech';
const testUrl = 'postgresql://neondb_owner:fixture@' + host + '/neondb';

describe('configuracao de homologacao manual', () => {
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
