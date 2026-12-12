/* global URL */
import dotenv from 'dotenv';

const HOST = 'ep-rapid-heart-b6j98wfb.c-2.sa-east-1.aws.neon.tech';

export function resolveHomologacaoUrl(envFile) {
  const values = dotenv.parse(envFile);
  if (!values.DATABASE_URL_TEST?.trim()) throw new Error('DATABASE_URL_TEST obrigatoria no .env.');
  const url = new URL(values.DATABASE_URL_TEST);
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || url.hostname !== HOST || url.pathname !== '/neondb' || (url.port && url.port !== '5432') || decodeURIComponent(url.username) !== 'neondb_owner' || !url.password) {
    throw new Error('Destino recusado. Use a conexao direta do projeto Neon de homologacao, usuario neondb_owner.');
  }
  url.search = '';
  url.hash = '';
  url.searchParams.set('sslmode', 'verify-full');
  return url.href;
}
