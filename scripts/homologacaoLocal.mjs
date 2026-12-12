/* global process, console, URL */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import dotenv from 'dotenv';
import pg from 'pg';
import { BASELINE_MIGRATIONS } from '../src/database/migrationGuard.js';
import { loadSeedDescriptors, classifySeed } from '../src/database/seeds/seedManifest.js';
import { hashPassword } from '../src/utils/password.js';

const FILE = resolve('.env.homologacao');
const HOST = 'ep-rapid-heart-b6j98wfb.c-2.sa-east-1.aws.neon.tech';
const PROJECT = 'calm-frost-30413176';
const BRANCH = 'br-silent-glade-b661cpop';
const EMAIL = 'admin-homologacao@example.invalid';
const reset = process.argv[2] === '--reset-admin';

async function main() {
  if (process.env.NODE_ENV === 'production' || process.env.RENDER || process.env.VERCEL || process.env.CI) throw new Error('Comando restrito ao terminal local.');
  if (process.argv.length > (reset ? 3 : 2)) throw new Error('Argumentos desconhecidos.');
  const values = dotenv.parse(await readFile(FILE));
  if (Object.keys(values).length !== 1 || !values.DATABASE_URL) throw new Error('O arquivo .env.homologacao deve conter somente DATABASE_URL.');
  const url = new URL(values.DATABASE_URL);
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || url.hostname !== HOST || url.pathname !== '/neondb' || (url.port && url.port !== '5432') || decodeURIComponent(url.username) !== 'neondb_owner' || !url.password) {
    throw new Error('Destino recusado. Use a conexao direta do projeto Neon de homologacao, usuario neondb_owner.');
  }
  // Reconstruct the URL parameters rather than inheriting potentially unsafe options.
  url.search = '';
  url.hash = '';
  url.searchParams.set('sslmode', 'verify-full');
  const dbUrl = url.href;
  const client = new pg.Client({ connectionString: dbUrl, connectionTimeoutMillis: 10000, query_timeout: 10000 });
  try {
    await client.connect();
    if (!client.connection.stream.encrypted || client.connection.stream.authorized !== true) throw new Error('TLS autorizado obrigatorio.');
    const { rows: [id] } = await client.query("SELECT current_database() AS db, current_setting('neon.project_id',true) AS project, current_setting('neon.branch_id',true) AS branch");
    if (id.db !== 'neondb' || id.project !== PROJECT || id.branch !== BRANCH) throw new Error('Identidade do Neon nao corresponde a homologacao.');
    const { rows: history } = await client.query('SELECT name FROM public.knex_migrations ORDER BY id');
    if (JSON.stringify(history.map(row => row.name)) !== JSON.stringify(BASELINE_MIGRATIONS)) throw new Error('Historico de migrations divergente. Nenhuma alteracao realizada.');
    const descriptors = await loadSeedDescriptors();
    const { rows: applied } = await client.query('SELECT nome_arquivo, checksum_sha256 FROM public.controle_seeds ORDER BY id');
    if (applied.length !== descriptors.length || descriptors.some(d => classifySeed(d, applied) !== 'APLICADO')) throw new Error('Historico de seeds divergente.');
    const { rows: [settings] } = await client.query('SELECT ativo, pix_habilitado, credito_habilitado FROM public.infinitepay_configuracoes WHERE id=1');
    if (!settings || settings.ativo || settings.pix_habilitado || settings.credito_habilitado) throw new Error('InfinitePay deve permanecer desativada na homologacao.');
    console.log('Banco de homologacao confirmado; TLS, 17 migrations e 11 seeds verificados.');
    if (reset) {
      if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Execute a redefinicao em terminal interativo, sem redirecionar a saida.');
      const password = 'Aa1!' + randomBytes(24).toString('base64url');
      const hash = await hashPassword(password);
      await client.query('BEGIN');
      try {
        const { rows } = await client.query("SELECT u.id FROM public.usuarios u JOIN public.niveis_acesso n ON n.id=u.nivel_acesso_id WHERE u.email=$1 AND u.ativo AND u.deletado_em IS NULL AND n.nome='admin' AND n.ativo FOR UPDATE OF u", [EMAIL]);
        if (rows.length !== 1) throw new Error('Administrador exclusivo de homologacao nao encontrado.');
        await client.query('UPDATE public.usuarios SET senha_hash=$1, atualizado_em=now() WHERE id=$2', [hash, rows[0].id]);
        await client.query('UPDATE public.sessoes SET revogada_em=now() WHERE usuario_id=$1 AND revogada_em IS NULL', [rows[0].id]);
        await client.query("INSERT INTO public.logs (usuario_id,tipo,acao,descricao,recurso_tipo,recurso_id) VALUES ($1,'SEGURANCA','HOMOLOGACAO_RESET_ADMIN','Senha de homologacao redefinida no terminal local','usuario',$1::text)", [rows[0].id]);
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      console.log('Login: ' + EMAIL + '\nSenha nova (guarde-a com seguranca): ' + password);
      return;
    }
  } finally { await client.end(); }
  // Do not inherit project configuration or credentials from the shell or .env.
  const allowed = new Set(['path','pathext','systemroot','windir','comspec','home','userprofile','appdata','localappdata','temp','tmp','tmpdir','lang','lc_all','term','systemdrive','homedrive','homepath']);
  const os = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
  const child = spawn(process.execPath, ['src/server.js'], {
    stdio: 'inherit',
    env: { ...os, DOTENV_CONFIG_PATH: FILE, NODE_ENV: 'development', PORT: '3333', BENEDITO_LOCAL_HOMOLOGACAO: 'true',
      DATABASE_URL: dbUrl, DB_SSL_MODE: 'require', DB_POOL_MAX: '5', JWT_SECRET: randomBytes(48).toString('hex'),
      ALLOWED_ORIGINS: 'http://127.0.0.1:3000', APP_PUBLIC_URL: 'http://127.0.0.1:3333', COOKIE_SAMESITE: 'lax',
      PUSH_ENABLED: 'false', R2_ENABLED: 'false', QZ_ENABLED: 'false', TRUST_PROXY: '0' },
  });
  child.on('error', () => { console.error('Nao foi possivel iniciar a API local.'); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code ?? 0; });
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => child.kill(signal));
}
main().catch(() => { console.error('Homologacao bloqueada: confira .env.homologacao, destino direto Neon, TLS e historico do banco. Nenhuma credencial sera exibida.'); process.exitCode = 1; });
