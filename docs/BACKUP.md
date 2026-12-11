# Backup PostgreSQL da Castro Pires

O workflow [Database Automático Backup](../.github/workflows/backup.yml) tem execução diária agendada para 06h17 UTC (03h17 em São Paulo, UTC−3) e aceita acionamento manual no GitHub Actions. Pode executar com o backend desligado.

## Acionamento

- Para executar, selecione Database Automático Backup em Actions e clique em Run workflow na branch `main`.
- Nos dois modos, o job exige o repositório `Novos-Projetos-SAAS/lanchonete-benedito-backend`, a branch `main` e a variável `BENEDITO_BACKUP_ENABLED=true`. Com a variável ausente ou desativada, o job é ignorado.
- O GitHub usa a branch padrão para o agendamento. Mantenha `main` como padrão e confira a execução diária em Actions. O início pode atrasar.
- O limite do job é de 45 minutos. Execuções concorrentes aguardam o backup ativo.

## 1. Cloudflare R2

1. Em https://dash.cloudflare.com/, acesse R2 object storage e crie o bucket **lanchonete-benedito-backup**, classe Standard, localização automática.
2. Mantenha o bucket privado: sem domínio público nem r2.dev.
3. Em API Tokens, crie um token exclusivo para este bucket com permissão Object Read & Write. Guarde o Access Key ID e o Secret Access Key em local seguro.
4. Anote o Account ID. O endpoint S3 será `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.
5. Opcionalmente, configure uma regra de ciclo de vida para expirar objetos sob `backups/postgres/` após 90 dias. Aplique somente após confirmar o primeiro backup e a restauração; a exclusão é definitiva. Avalie custos e exigências de retenção.

Use bucket privado e token exclusivos para backup.

## 2. Healthchecks

Crie um check exclusivo em https://healthchecks.io/:

- Nome sugerido `Castro Pires - Backup PostgreSQL`.
- Configure o check diário para 06h17 UTC, com margem para a fila do GitHub Actions e os 45 minutos do job. Uma margem inicial de 90 minutos permite detectar a ausência do ping diário.
- Configure uma integração de alertas e teste o recebimento.

Copie a URL de ping do check, sem o sufixo /fail. Ela é secreta.

## 3. GitHub Actions Secrets

Crie os seis secrets no [repositório do Castro Pires](https://github.com/Novos-Projetos-SAAS/lanchonete-benedito-backend/settings/secrets/actions).

| Secret | Valor |
| --- | --- |
| BENEDITO_DATABASE_URL | URL direta com TLS do PostgreSQL exclusivo do Castro Pires, com permissão de leitura dos objetos a copiar |
| BENEDITO_R2_ACCOUNT_ID | Account ID da Cloudflare |
| BENEDITO_R2_ACCESS_KEY_ID | Access Key ID do token exclusivo |
| BENEDITO_R2_SECRET_ACCESS_KEY | Secret Access Key do token exclusivo |
| BENEDITO_R2_BUCKET_NAME | lanchonete-benedito-backup |
| BENEDITO_HEALTHCHECKS_URL | URL de ping do check exclusivo |

Confirme a identidade do banco e do bucket antes de habilitar o job. Para Neon, selecione a conexão direta no painel e mantenha os parâmetros TLS.

## 4. Primeiro backup

1. Abra [Actions do backend Castro Pires](https://github.com/Novos-Projetos-SAAS/lanchonete-benedito-backend/actions).
2. Selecione Database Automático Backup e clique em Run workflow, branch main.
3. Confirme que todos os passos ficaram verdes.
4. Confira no bucket os dois objetos em `backups/postgres/YYYY/MM/` (datas UTC):

   - `backup-lanchonete-benedito-YYYY-MM-DD_HH-MM-SS.dump.gz`
   - `backup-lanchonete-benedito-YYYY-MM-DD_HH-MM-SS.dump.gz.sha256`

5. Confirme o ping de sucesso no Healthchecks e realize a restauração de teste descrita abaixo.

O workflow detecta a versão do servidor por uma consulta somente leitura, instala o cliente PostgreSQL da mesma versão principal (mínimo 15) e gera um dump custom. Verifica catálogo e leitura do dump com pg_restore sem conexão de restauração, gzip e SHA-256. Envia via AWS CLI e confirma o tamanho de cada objeto remoto. O hash é enviado por último; objetos sem o hash correspondente não devem ser considerados backups completos. O SHA-256 remoto deve ser conferido após baixar os dois objetos. Nenhum backup é publicado como artifact do GitHub.

## 5. Validar e restaurar em ambiente isolado

Baixe os dois arquivos de mesmo nome pelo dashboard privado do R2 e guarde-os em um diretório local seguro. Use Linux/WSL com gzip, sha256sum e os clientes PostgreSQL compatíveis (preferencialmente a mesma versão principal da origem). Crie um banco de teste vazio e separado, com extensões necessárias e versão compatível. Nunca use DATABASE_URL de produção como destino.

```bash
# Substitua o nome pelo arquivo realmente baixado.
set -euo pipefail
umask 077
BACKUP="backup-lanchonete-benedito-YYYY-MM-DD_HH-MM-SS.dump.gz"
sha256sum -c "$BACKUP.sha256"
gzip -t "$BACKUP"
gzip -dc "$BACKUP" > restore-test.dump
pg_restore --list restore-test.dump
# Informe a conexão do banco de TESTE, sem registrá-la no histórico.
read -r -s -p "URL direta do banco de TESTE isolado: " RESTORE_DATABASE_URL
echo
test -n "$RESTORE_DATABASE_URL"
pg_restore --dbname="$RESTORE_DATABASE_URL" --no-password \
  --exit-on-error --no-owner --no-privileges --single-transaction restore-test.dump
unset RESTORE_DATABASE_URL
```

Verifique a URL de destino antes do comando pg_restore. Não utilize --clean, --create ou comandos de exclusão no banco de produção. As opções --no-owner e --no-privileges são destinadas à restauração de teste; roles, grants, configurações do servidor e outros objetos globais devem ser recuperados separadamente quando necessário. Valide tabelas, contagens e funcionalidades do aplicativo em ambiente de teste sem serviços externos ativos. Depois, descarte de forma segura os arquivos locais e a base de teste conforme a política de dados.

## 6. Operação e limites

- Em caso de falha, consulte o job no GitHub Actions e o Healthchecks. Se uma notificação falhar, o job também pode aparecer como falho, mesmo que os arquivos já tenham sido enviados.
- Não reexecute usando a URL de outro sistema. Corrija a configuração e execute novamente.
- O workflow não exclui backups remotos. Se uma execução interrompida deixar um objeto sem hash, investigue antes de removê-lo.
- Este é um backup lógico do banco, não um backup de imagens R2, configurações da hospedagem, secrets, roles globais ou recuperação ponto a ponto (PITR).
- O SHA-256 detecta alterações acidentais, mas não substitui controles de acesso e proteção contra exclusão maliciosa. Considere uma segunda cópia com credenciais independentes.
- Uma execução verde confirma a geração e o envio, não uma restauração bem-sucedida. Repita a restauração de teste periodicamente.
