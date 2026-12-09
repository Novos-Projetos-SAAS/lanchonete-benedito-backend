# Lanchonete Benedito

API de cardápio, pedidos públicos, PDV e administração. O backend usa Node.js 22–24, Express 5, Knex/PostgreSQL 15+, Socket.IO e Vitest. As rotas `/api/v1` separam acesso público, autenticação e administração com permissões. O sistema também fornece relatórios, auditoria, impressão e integrações opcionais de pagamento e notificações.

## Execução local

Crie um banco PostgreSQL vazio exclusivo do Benedito. Para a suíte de integração, crie outro banco vazio e mantenha TLS autorizado nas duas conexões.

```bash
npm ci
cp .env.example .env
# Preencha DATABASE_URL, JWT_SECRET e ADMIN_NAME/EMAIL/PASSWORD.
npm run db:migrate
npm run db:seed
npm run dev
```

No PowerShell, use `Copy-Item .env.example .env`. Gere um `JWT_SECRET` exclusivo com pelo menos 32 caracteres. A senha inicial exige 12 caracteres, maiúscula, minúscula e número. Configure `ALLOWED_ORIGINS` com a origem exata do frontend. Deixe `COOKIE_DOMAIN` vazio para restringir as sessões ao host da API. Em desenvolvimento e homologação, use hosts e credenciais exclusivos.

A API local usa `http://localhost:3333/api/v1`. Consulte `/api/v1/health`, `/api/v1/ready` e `/docs`. Use essa API no frontend Benedito. A loja começa fechada, com catálogo vazio. Cadastre as categorias, os produtos e os horários no painel antes de aceitar pedidos.

As 46 migrations históricas são aplicadas na sequência original. O runner instala dez seeds versionadas de estrutura e configuração do Benedito. O catálogo e as imagens comerciais do sistema de origem ficam restritos ao histórico de seeds.

## Validação

```bash
npm run lint
npm run test:unit
npm run db:migrate:status
npm run db:seed:status
# Com os dois bancos isolados e RUN_DB_INTEGRATION=true no processo:
npm run test:integration
```

O backend executa diretamente os módulos JavaScript com `npm start`. Veja os requisitos do [banco e da suíte de integração](docs/INSTALACAO_ZERO.md).

## Publicação

Publicação de código segue o fluxo descrito em [PUBLICAR_GITHUB.md](PUBLICAR_GITHUB.md). Em hospedagem autorizada, configure `NODE_ENV=production`, `APP_PUBLIC_URL`, os segredos e a origem do frontend no serviço. Execute migrations e seeds no banco exclusivo antes de liberar tráfego.

Habilite InfinitePay, Web Push, R2, QZ ou impressão Android somente com configuração própria e homologação. O aplicativo Android precisa de adaptação separada. O [backup](docs/BACKUP.md) requer acionamento manual e credenciais próprias.
