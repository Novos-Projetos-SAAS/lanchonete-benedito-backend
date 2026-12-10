# Backend Castro Pires

- Stack de Node.js 22–24, npm, Express 5, Knex, PostgreSQL 15+ e Socket.IO. Use ESM e siga a separação de rotas, controllers, services, repositories e schemas Zod.
- Use `npm ci`, `npm run dev`, `npm run lint` e `npm run test:unit`. A suíte `npm run test:integration` requer opt-in e bancos de desenvolvimento e teste distintos com TLS autorizado.
- Preserve contratos `/api/v1`, cookies, CSRF, permissões e integração Socket.IO do frontend. Mantenha valores monetários em representação exata e respeite as transações, os filtros de liberação operacional e a idempotência existentes.
- Use PostgreSQL e credenciais exclusivos do Castro Pires. Instale a baseline por domínio em banco vazio. Preserve migrations e seeds após sua aplicação e acrescente novas versões quando necessário. Mantenha a lista de seeds ativa livre de dados comerciais ou pessoais da origem.
- Centralize nomes comerciais em `src/config/brand.js`. Use preto, amarelo, off-white e vermelho da marca em PDFs. Mantenha comprovantes térmicos legíveis em monocromia.
- Para aceite, confira lint, testes pertinentes, migração e seeds em banco isolado, readiness, catálogo vazio, autenticação e contrato com o frontend.
- Publique somente no origin `Novos-Projetos-SAAS/lanchonete-benedito-backend` após validar o histórico, os workflows e a ausência de segredos. Use fast-forward ou o fluxo de proteção da branch. Mantenha o upstream original em modo somente leitura.
