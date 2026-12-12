# Homologação local — Benedito

Use Node.js 22, branch feat/comandas e o projeto Neon benedito-lanchonete-test (conta Matheus). Não altere Render, Vercel ou o .env de produção.

1. Execute `npm ci`.
2. No Neon, selecione o projeto de testes, branch production, database neondb, role neondb_owner. Copie a connection string. A URL com pooling do endpoint autorizado também é aceita e normalizada para conexão direta.
3. Adicione `DATABASE_URL_TEST=...` ao `.env` do backend, preservando a `DATABASE_URL` existente. O inicializador lê exclusivamente `DATABASE_URL_TEST` do arquivo e não carrega as demais credenciais no processo da API. Não compartilhe esse valor.
4. Execute `npm run homologacao:check` para validar a configuração sem alterar dados. Depois execute `npm run homologacao:senha` uma vez. O comando verifica o destino, substitui a senha do administrador de teste por uma aleatória, revoga sessões e a exibe somente no terminal. Guarde-a num gerenciador de senhas.
5. Execute `npm run homologacao`. A API fica em http://localhost:3333, com credenciais e integrações externas isoladas, CORS para http://localhost:3000, JWT novo a cada inicialização.
6. No frontend (mesma branch), execute `npm ci` e `npm run homologacao`. Abra http://localhost:3000/admin.

`DATABASE_URL_TEST` é exclusiva da homologação manual. `DATABASE_TEST_URL` continua reservada aos testes automatizados de integração e `DATABASE_URL` ao funcionamento normal. Não execute db:deploy, db:seed ou db:rollback nesse banco já preparado. O inicializador verifica a identidade do projeto/branch/database, TLS autorizado e histórico de migrations e seeds, sem aplicar novas migrations. Se o histórico divergir, interrompa e investigue.

O acesso de outros dispositivos e impressora real requer preparação separada. Não exponha a API local na internet.

Os processos continuam vinculados ao loopback IPv4 (127.0.0.1), sem exposição na rede local. Os endereços HTTP do navegador e da API usam localhost.

## Atualização 018 (estornos)

Pare a API e o frontend. Em ambos, atualize feat/comandas com git pull --ff-only. No backend, execute npm ci, npm run homologacao:migrate, npm run homologacao:check e npm run homologacao. O comando migrate aceita exclusivamente o destino de homologação autorizado, confere TLS, o prefixo exato até 017 e as seeds existentes, e aplica somente 018. Se falhar, não tente db:rollback ou db:deploy. No frontend, npm ci e npm run homologacao. Entre novamente se necessário. Não altere DATABASE_URL.

## Perfil Garçom

Pare os processos da homologação anterior. No backend da branch do Garçom, execute `npm run homologacao:migrate` para atualizar até a migration 021, que permite registrar a dispensa de impressão em um pedido ativo. Se a seed do Garçom estiver pendente, execute `npm run homologacao:seed-garcom` uma vez. O comando exige o banco autorizado e o histórico validado até a seed 011. Aplica somente a seed 012, com o cargo e a permissão de entrega.

Execute `npm run homologacao` nos dois projetos. Em **Equipe**, crie uma conta com nível `garcom`. Use uma janela anônima para manter o login do garçom separado do login da cozinha.

O inicializador da branch original `feat/comandas` espera o histórico até a seed 011. Depois da atualização, use o inicializador da branch do Garçom para acessar esse banco de teste.
