# PostgreSQL da Lanchonete Benedito

1. Crie um banco exclusivo do Benedito, vazio, com permissões para criar as tabelas, índices e funções do esquema.
2. Configure o `.env` a partir de `.env.example`. Para PostgreSQL remoto, use TLS autorizado. Mantenha o certificado da CA em `DB_SSL_CA` quando necessário.
3. Rode `npm run db:migrate`. As migrations históricas `001` a `046` seguem a ordem exigida pelos contratos de pedidos, relatórios, pagamentos e impressão.
4. Rode `npm run db:seed` com os valores iniciais de `ADMIN_*`. O manifesto mantém as seeds de acesso, permissões, pagamentos, relatórios, conta administrativa e loja. O runner registra checksums e trata novas execuções como idempotentes.
5. Confira `npm run db:migrate:status` e `npm run db:seed:status`. Use `/api/v1/ready` para validar a conexão da API com o banco.

Para os testes de integração, informe `DATABASE_TEST_URL` e `DATABASE_URL` de ambientes distintos e execute `npm run test:integration` com `RUN_DB_INTEGRATION=true` no processo. O guard exige TLS autorizado e verifica a identidade real das duas conexões. Execute somente em bases de desenvolvimento e teste.

Em homologação, confirme que o cardápio inicia vazio. Cadastre dados próprios pelo painel e valide entrega, retirada, permissões, PDV, impressão e relatórios com dados de teste.
