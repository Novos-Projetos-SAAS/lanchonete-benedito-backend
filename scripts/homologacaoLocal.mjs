/* global process, console */
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { resolveHomologacaoUrl, HomologacaoError, pendingHomologacaoSeeds, safeHomologacaoDiagnostic } from './homologacaoConfig.mjs';
import pg from 'pg';
import knex from 'knex';
import { BASELINE_MIGRATIONS } from '../src/database/migrationGuard.js';
import { loadSeedDescriptors } from '../src/database/seeds/seedManifest.js';
import { applySeedDescriptor } from '../src/database/seeds/applySeedDescriptor.js';
import { cadastrarBebidas } from './cadastrarBebidas.mjs';
import { resetHomologacaoAdmin } from './homologacaoAdmin.mjs';

const FILE = resolve('.env');
const ISOLATED_ENV = resolve('scripts/homologacao.env');
const PROJECT = 'calm-frost-30413176';
const BRANCH = 'br-silent-glade-b661cpop';
const EMAIL = 'admin-homologacao@example.invalid';
const identityQuery = "SELECT current_database() AS db, current_setting('neon.project_id',true) AS project, current_setting('neon.branch_id',true) AS branch";
const isHomologacao = (id) => id?.db === 'neondb' && id.project === PROJECT && id.branch === BRANCH;
const reset = process.argv[2] === '--reset-admin';
const check = process.argv[2] === '--check';
const migrate = process.argv[2] === '--migrate';
const registerDrinks = process.argv[2] === '--catalogo-bebidas';
const seedWaiter = process.argv[2] === '--seed-garcom';
const updateSeeds = seedWaiter || process.argv[2] === '--seeds';
let stage = 'inicializacao';

function openHomologacaoDb(dbUrl) {
  return knex({
    client: 'pg',
    connection: { connectionString: dbUrl },
    pool: {
      min: 0,
      max: 2,
      afterCreate(connection, done) {
        connection.query(identityQuery, (error, result) => {
          const stream = connection.connection.stream;
          if (error || !stream.encrypted || stream.authorized !== true || !isHomologacao(result?.rows[0])) {
            return done(new HomologacaoError('Conexao de homologacao nao autorizada.'), connection);
          }
          done(null, connection);
        });
      },
    },
    migrations: { directory: resolve('src/database/migrations'), extension: 'js', tableName: 'knex_migrations' },
  });
}

async function main() {
  if (process.env.NODE_ENV === 'production' || process.env.RENDER || process.env.VERCEL || process.env.CI) throw new HomologacaoError('Comando restrito ao terminal local.');
  if (process.argv.length > (reset || check || migrate || updateSeeds || registerDrinks ? 3 : 2)) throw new HomologacaoError('Argumentos desconhecidos.');
  const mobileOrigin = process.env.HOMOLOGACAO_SITE_URL;
  if (mobileOrigin && !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(mobileOrigin)) {
    throw new HomologacaoError('HOMOLOGACAO_SITE_URL deve ser a origem HTTPS do túnel trycloudflare.com, sem barra final.');
  }
  stage = 'arquivo';
  const content = await readFile(FILE);
  stage = 'configuracao';
  const dbUrl = resolveHomologacaoUrl(content);
  stage = 'conexao';
  const client = new pg.Client({ connectionString: dbUrl, connectionTimeoutMillis: 10000, query_timeout: 10000 });
  try {
    await client.connect();
    if (!client.connection.stream.encrypted || client.connection.stream.authorized !== true) throw new HomologacaoError('TLS autorizado obrigatorio.');
    stage = 'identidade';
    const { rows: [id] } = await client.query(identityQuery);
    if (!isHomologacao(id)) throw new HomologacaoError('Identidade do Neon nao corresponde a homologacao.');
    stage = 'migrations';
    const { rows: history } = await client.query('SELECT name FROM public.knex_migrations ORDER BY id');
    const names = history.map(row => row.name);
    const exact = JSON.stringify(names) === JSON.stringify(BASELINE_MIGRATIONS);
    const knownPrefix = names.length >= 17
      && JSON.stringify(names) === JSON.stringify(BASELINE_MIGRATIONS.slice(0, names.length));
    if (!exact && !(migrate && knownPrefix)) throw new HomologacaoError('Historico de migrations divergente. Se estiver entre a migration 017 e a 020, use npm run homologacao:migrate. Nenhuma alteracao realizada.');
    stage = 'seeds';
    const descriptors = await loadSeedDescriptors();
    const { rows: applied } = await client.query('SELECT nome_arquivo, checksum_sha256 FROM public.controle_seeds ORDER BY id');
    const pending = pendingHomologacaoSeeds(descriptors, applied);
    stage = 'integracoes';
    const { rows: [settings] } = await client.query('SELECT ativo, pix_habilitado, credito_habilitado FROM public.infinitepay_configuracoes WHERE id=1');
    if (!settings || settings.ativo || settings.pix_habilitado || settings.credito_habilitado) throw new HomologacaoError('InfinitePay deve permanecer desativada na homologacao.');
    if (migrate) {
      if (exact) { console.log('Migrations de homologacao em dia.'); return; }
      stage = 'migracao de homologacao';
      const local = (await readdir(resolve('src/database/migrations'))).filter(name => name.endsWith('.js')).sort();
      if (JSON.stringify(local) !== JSON.stringify(BASELINE_MIGRATIONS)) throw new HomologacaoError('Manifesto local de migrations divergente.');
      const db = openHomologacaoDb(dbUrl);
      try {
        await db.migrate.latest();
        const after = await db('knex_migrations').orderBy('id').pluck('name');
        if (JSON.stringify(after) !== JSON.stringify(BASELINE_MIGRATIONS)) throw new HomologacaoError('Historico apos migracao divergente.');
        console.log('Migrations pendentes aplicadas apenas ao banco de homologacao. Nenhuma seed executada.');
      } finally { await db.destroy(); }
      return;
    }
    if (registerDrinks) {
      stage = 'catalogo de bebidas de homologacao';
      const db = openHomologacaoDb(dbUrl);
      try {
        const registered = await cadastrarBebidas(db);
        console.log(JSON.stringify(registered, null, 2));
      } finally { await db.destroy(); }
      return;
    }
    if (updateSeeds) {
      const targets = seedWaiter ? pending.filter(({ file }) => file === '012_garcom.js') : pending;
      if (!targets.length) { console.log('Seeds solicitadas ja aplicadas.'); return; }
      stage = 'seeds de homologacao';
      const db = openHomologacaoDb(dbUrl);
      try {
        for (const descriptor of targets) await applySeedDescriptor(db, descriptor);
        const after = await db('controle_seeds').select('nome_arquivo', 'checksum_sha256').orderBy('id');
        const remaining = pendingHomologacaoSeeds(descriptors, after);
        if (targets.some(({ file }) => remaining.some((descriptor) => descriptor.file === file))) {
          throw new HomologacaoError('Ainda existem seeds solicitadas pendentes.');
        }
        console.log('Seeds confirmadas no banco de homologacao.');
      } finally { await db.destroy(); }
      return;
    }
    if (pending.some(({ file }) => file === '012_garcom.js')) {
      stage = 'seeds';
      throw new HomologacaoError('Seed do Garcom pendente. Execute npm run homologacao:seed-garcom.');
    }
    console.log('Banco de homologacao confirmado; TLS, ' + BASELINE_MIGRATIONS.length + ' migrations e ' + applied.length + ' seeds verificados.');
    if (pending.length) console.log('Imagens de bebidas pendentes. Execute npm run homologacao:seeds quando o catalogo estiver preparado.');
    if (check) return;
    if (reset) {
      stage = 'senha do administrador';
      if (!process.stdin.isTTY || !process.stdout.isTTY) throw new HomologacaoError('Execute a redefinicao em terminal interativo, sem redirecionar a saida.');
      const password = await resetHomologacaoAdmin(client, EMAIL, value => { stage = value; });
      console.log('Login: ' + EMAIL + '\nSenha nova (guarde-a com seguranca): ' + password);
      return;
    }
  } finally { await client.end(); }
  stage = 'inicializacao da API';
  // Do not inherit project configuration or credentials from the shell or .env.
  const allowed = new Set(['path','pathext','systemroot','windir','comspec','home','userprofile','appdata','localappdata','temp','tmp','tmpdir','lang','lc_all','term','systemdrive','homedrive','homepath']);
  const os = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
  const child = spawn(process.execPath, ['src/server.js'], {
    stdio: 'inherit',
    env: { ...os, DOTENV_CONFIG_PATH: ISOLATED_ENV, NODE_ENV: 'development', PORT: '3333', BENEDITO_LOCAL_HOMOLOGACAO: 'true',
      DATABASE_URL: dbUrl, DB_SSL_MODE: 'require', DB_POOL_MAX: '5', JWT_SECRET: randomBytes(48).toString('hex'),
      ALLOWED_ORIGINS: ['http://localhost:3000', mobileOrigin].filter(Boolean).join(','),
      APP_PUBLIC_URL: 'http://localhost:3333', COOKIE_SAMESITE: 'lax',
      PUSH_ENABLED: 'false', R2_ENABLED: 'false', QZ_ENABLED: 'false', TRUST_PROXY: '0' },
  });
  child.on('error', () => { console.error('Nao foi possivel iniciar a API local.'); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code ?? 0; });
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => child.kill(signal));
}
main().catch(error => { console.error('Homologacao bloqueada [' + stage + ']: ' + safeHomologacaoDiagnostic(error, stage)); process.exitCode = 1; });
