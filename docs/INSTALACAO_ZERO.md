# PostgreSQL da Castro Pires

1. Crie um banco exclusivo do Castro Pires, vazio, com permissões para criar as tabelas, índices e funções do esquema.
2. Configure o `.env` a partir de `.env.example`. Para PostgreSQL remoto, use TLS autorizado. Mantenha o certificado da CA em `DB_SSL_CA` quando necessário.
3. Com o banco vazio e os valores iniciais de `ADMIN_*` configurados, rode `npm run db:deploy`. O comando aplica a baseline por domínio e executa as seeds de acesso, permissões, pagamentos, relatórios, conta administrativa e loja. O runner registra checksums e trata novas execuções das seeds como idempotentes.

A primeira aplicação exige um banco vazio. O comando recusa históricos da cadeia anterior. Para compatibilizar uma instalação antiga, preserve a base original e ensaie em uma cópia. Use a versão anterior para ler os dados. Inspecione os tipos de produto antigos e defina o mapeamento antes de importar os dados na nova base.
4. Confira `npm run db:migrate:status` e `npm run db:seed:status`. Use `/api/v1/ready` para validar a conexão da API com o banco.

Para os testes de integração, informe `DATABASE_TEST_URL` e `DATABASE_URL` de ambientes distintos e execute `npm run test:integration` com `RUN_DB_INTEGRATION=true` no processo. O guard exige TLS autorizado e verifica a identidade real das duas conexões. Execute somente em bases de desenvolvimento e teste.

Em homologação, confirme que o cardápio inicia vazio. Cadastre dados próprios pelo painel e valide entrega, retirada, permissões, PDV, impressão e relatórios com dados de teste.
