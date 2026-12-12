/* global URL */
import dotenv from 'dotenv';
import { inspectSeedHistory } from '../src/database/testIntegrity.js';
import { BEVERAGE_IMAGES_SEED } from '../src/database/seeds/seedManifest.js';

const HOST = 'ep-rapid-heart-b6j98wfb.c-2.sa-east-1.aws.neon.tech';
const POOLER = HOST.replace('.c-2', '-pooler.c-2');

export class HomologacaoError extends Error {}

export function pendingHomologacaoSeeds(descriptors, applied) {
  let pending;
  try {
    ({ pending } = inspectSeedHistory(applied, descriptors));
  } catch (error) {
    throw new HomologacaoError('Historico de seeds divergente.', { cause: error });
  }
  if (pending.some((file) => ![BEVERAGE_IMAGES_SEED, '012_garcom.js'].includes(file))) {
    throw new HomologacaoError('Historico de seeds incompleto. A homologacao aceita somente as seeds de bebidas e do Garcom como pendentes.');
  }
  return descriptors.filter((descriptor) => pending.includes(descriptor.file));
}

export function resolveHomologacaoUrl(envFile) {
  const values = dotenv.parse(envFile);
  if (!values.DATABASE_URL_TEST?.trim()) throw new HomologacaoError('DATABASE_URL_TEST ausente ou vazia no .env.');
  let url;
  try { url = new URL(values.DATABASE_URL_TEST); } catch { throw new HomologacaoError('DATABASE_URL_TEST nao e uma URL PostgreSQL valida. Copie somente a connection string, sem o comando psql.'); }
  if (!['postgresql:', 'postgres:'].includes(url.protocol)) throw new HomologacaoError('DATABASE_URL_TEST deve comecar com postgresql:// ou postgres://.');
  if (![HOST, POOLER].includes(url.hostname)) throw new HomologacaoError('Destino recusado: host nao pertence ao endpoint autorizado do Neon de homologacao.');
  if (url.pathname !== '/neondb' || (url.port && url.port !== '5432')) throw new HomologacaoError('Destino recusado: use o banco neondb e a porta padrao do PostgreSQL.');
  if (url.username !== 'neondb_owner' || !url.password) throw new HomologacaoError('Destino recusado: use o usuario neondb_owner e a senha da conexao.');
  // Aceita a URL padrao do console Neon, mas conecta diretamente ao mesmo endpoint.
  url.hostname = HOST;
  url.search = '';
  url.hash = '';
  url.searchParams.set('sslmode', 'verify-full');
  return url.href;
}

export function safeHomologacaoDiagnostic(error, stage) {
  if (error instanceof HomologacaoError) return error.message;
  if (stage === 'arquivo' && error?.code === 'ENOENT') return 'Arquivo .env nao encontrado na raiz do backend.';
  const messages = {
    '28P01': 'Neon recusou a senha ou o usuario. Copie novamente a connection string do projeto de testes.',
    '28000': 'Neon recusou a autenticacao. Confira a role e a senha.',
    '3D000': 'Banco neondb nao encontrado.',
    'ENOTFOUND': 'Falha DNS ao localizar o endpoint Neon.',
    'EAI_AGAIN': 'Falha temporaria de DNS.',
    'ECONNREFUSED': 'Conexao recusada pelo servidor.',
    'ECONNRESET': 'Conexao interrompida pelo servidor.',
    'ETIMEDOUT': 'Tempo limite de conexao excedido.',
    'CERT_HAS_EXPIRED': 'Certificado TLS expirado.',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE': 'Cadeia de certificados TLS nao reconhecida.',
    'SELF_SIGNED_CERT_IN_CHAIN': 'Certificado TLS nao confiavel.',
    'ERR_TLS_CERT_ALTNAME_INVALID': 'Certificado TLS nao corresponde ao endpoint.',
    '42P01': 'Tabela obrigatoria ausente. Confira as migrations, sem executa-las automaticamente.',
    '42P08': 'Conflito de tipos nos parametros SQL.',
    '42804': 'Tipo de dado incompativel no PostgreSQL.',
    '23514': 'Restricao de integridade PostgreSQL violada.',
    '42501': 'Permissao PostgreSQL insuficiente.',
  };
  if (Object.hasOwn(messages, error?.code ?? '')) return messages[error.code];
  if (stage === 'conexao') return 'Falha ao conectar ao Neon. Confira a rede, a porta 5432 e as credenciais.';
  return 'Falha na etapa ' + stage + '. Nenhuma credencial sera exibida.';
}
