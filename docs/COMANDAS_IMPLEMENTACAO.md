# Comandas de consumo — implementação incremental

## Referências e escopo

- Resenha Bar: referências analisadas: resenha-bar-backend `48f8366b911073f827faa97b24cb4293ae91c6fc` e resenha-bar-frontend `3f4bac68cb50d0a887814a588bd52c1ef45eeadb`.
- Benedito: backend `f76b0fbe3d2a325e64d663c4b5047ad438610310`, frontend `699aaa18b7ff6588770a588a3e3ec4f8c50a2cb8`.
- Branch de trabalho: `feat/comandas`. Sem deploy ou alteração de banco de produção nesta etapa.

## Etapa inicial

A migration 012 cria mesas, comandas de consumo e histórico. O identificador da comanda de consumo é distinto do tipo COMANDA da fila de impressão. A ocupação deve ser derivada da comanda ativa, não de um segundo status mutável na mesa. A unicidade parcial impede duas contas ativas na mesma mesa. Mesa opcional permite atendimento de balcão. O histórico mantém vínculos com os operadores. O rollback bloqueia perda de dados operacionais.

A migration 012 é apenas infraestrutura: nenhuma rota pública/administrativa, lançamento, recebimento ou integração financeira é ativada. Nenhum dado comercial foi importado e as seeds anteriores ficam intactas.

## Decisões para as etapas seguintes

1. Cadastrar permissões em nova seed versionada e criar rotas administrativas com autenticação, CSRF, autorização e auditoria existentes. Serializar abertura/transferência/desativação usando bloqueios de mesa; cancelar apenas conforme estado operacional e financeiro. Validar identificação quando não houver mesa.
2. Associar pedidos por FK e adicionar CONSUMO_LOCAL preservando os contratos ENTREGA/RETIRADA. Separar a precificação de itens da validação do pagamento. Permitir telefone e forma de pagamento ausentes apenas nesse novo fluxo. Não utilizar RETIRADA ou métodos fictícios para contornar restrições.
3. Usar idempotência e transações para lançamentos, com snapshots de produtos, pães e adicionais. Recalcular o total pelo servidor. Definir ordem global de bloqueios entre mesa, comanda, pedidos e recebimentos; testar concorrência.
4. Reaproveitar a liberação operacional e os eventos existentes. Preservar integralmente os guards da InfinitePay. Imprimir por lançamento com deduplicação; diferenciar extrato e recibo da comanda.
5. Implementar fechamento e pagamentos mistos com valores em centavos, chave única e conciliação; bloquear alteração direta de pagamento em pedidos vinculados. Cancelamentos após recebimento exigem estorno auditável. Não ativar recebimentos antes de existir fonte financeira consistente e testes.
6. Integrar relatórios evitando somar pedidos e comandas como duas receitas. Diferenciar consumo, produção e recebimentos por data efetiva. Caixa, sangria, suprimento e conferência ficam em fase própria.
7. Frontend TypeScript: reutilizar componentes administrativos, catálogo, TanStack Query, permissões e eventos existentes. QR Code público e pagamento online de comandas ficam fora da primeira entrega.

## Verificação

- `npm run check:source`, `npm run lint`, `npm run test:unit`.
- Aplicar migrations em PostgreSQL de teste isolado, nunca no banco de produção para esta validação; conferir instalação vazia e atualização 011 → 012 com dados existentes.
- `npm run test:integration` com opt-in e DATABASE_TEST_URL distinto de DATABASE_URL, conforme AGENTS.md.
- Validar rejeição de duas comandas ativas, cancelamento inválido, comanda sem mesa, liberação após cancelamento e rollback protegido.
- Nenhuma aprovação de integração, build ou deploy é presumida.

## Etapa 2 — API administrativa de atendimento

- Seed 006 acrescenta seis permissoes sem conceder acesso automatico aos colaboradores. Admin conserva o acesso inerente.
- GET/POST /api/v1/admin/mesas; PATCH /api/v1/admin/mesas/:id.
- GET/POST /api/v1/admin/comandas; GET /api/v1/admin/comandas/:id e /historico; POST /:id/transferir e /:id/cancelar.
- Abertura: JSON com mesa_id opcional, cliente_nome opcional (obrigatorio se sem mesa), chave UUID v4 obrigatoria. Retentativa usa a mesma chave; o resultado e consultado novamente pelo ID. Chave segregada de pedidos, com janela de 24 horas conforme politica de limpeza.
- Transferencia: { mesa_id: string | null, versao: number }. Cancelamento: { motivo: string, versao: number }. Cancelamento somente de comanda aberta sem consumo nesta fase.
- Listagens paginadas com filtro de situacao/status. Sem exclusao fisica. Escritas auditadas na mesma transacao. A desativacao e troca do numero de mesa ocupada sao bloqueadas.
- Abertura presencial administrativa segue a regra atual de pedidos PAINEL, independente do horario de delivery. Caixa, pedidos, fechamento, pagamentos e Socket.IO ainda nao integrados. Nao disponibilizar em producao sem homologacao.
- Ao integrar pedidos, revisar cancelamento/transferencia e ordem de locks, incluindo pedidos e registros financeiros; manter o cancelamento de comanda com consumo bloqueado ate existir fluxo seguro.

## Etapa 3 — pedidos de consumo local

Migration 013: FK pedidos.comanda_id, modalidade CONSUMO_LOCAL exclusiva do painel, telefone e metodo de pagamento opcionais apenas para consumo local (pagamento pendente, sem forma de pagamento nesta etapa). Trigger preserva vinculo e campos historicos do pedido e impede inclusao em comanda nao aberta. A view de vendas anterior exclui consumo local ate conciliacao; nao modificar as funcoes/guards historicos de InfinitePay.

Novas permissoes da seed 007: comandas.lancar e comandas.cancelar_pedido. Contratos:
- GET /api/v1/admin/comandas/:id/pedidos (paginado).
- GET /api/v1/admin/comandas/:id/pedidos/:pedidoId.
- POST /api/v1/admin/comandas/:id/pedidos: { chave: UUID v4, versao: inteiro, itens: itens do catalogo, observacoes?: string }. Reenvio com mesma chave e payload retorna resultado original enquanto o registro de idempotencia existir (janela de retencao de 24 horas); apos replay consultar comanda para estado atual.
- POST /api/v1/admin/comandas/:id/pedidos/:pedidoId/cancelar: { versao, versao_pedido, motivo }.

Preco compartilhado com delivery/retirada, sem recalcular pedidos anteriores. Total refeito pela soma dos pedidos nao cancelados, dentro de transacao com lock da comanda. Cancelamento de comanda exige ausencia de pedidos ativos, inclusive de valor zero. Pedidos locais ficam isolados das rotas genericas de pedidos e dos relatorios legados nesta fase. Sem impressao, notificacao de cozinha ou pagamento; cancelamento apenas PENDENTE sem impressao. Apos esta etapa, atualizar contratos de frontend, habilitar producao e impressao de forma coordenada, rever locks e integrar fechamento/relatorios. Nao liberar em producao.

Testes novos: tabOrderService.test.js e tabOrdersSchema.integration.test.js. Execucao ainda pendente em ambiente autorizado; revisar tambem a compatibilidade da view em PostgreSQL 15+ e validar upgrade com registros legados antes de homologar.

## Etapa 4 — producao, impressao e tempo real

Migration 014 amplia somente os estados dos pedidos locais; seed 008 concede a nova permissao comandas.producao por atribuicao explicita. GET /api/v1/admin/cozinha/comandas (paginado, filtro status, itens e adicionais) exige comandas.listar. POST /api/v1/admin/comandas/:id/pedidos/:pedidoId/status exige comandas.producao e { versao, versao_pedido, status }. Transicoes sequenciais PENDENTE -> EM_PREPARO -> PRONTO_PARA_RETIRADA -> ENTREGUE (servido). Pagamento continua pendente.

A criacao chama o servico de liberacao existente na mesma transacao. Impressao automatica conforme configuracao da loja e imprimir_pedidos_painel; dedup por pedido, snapshot da mesa no lancamento e identificacao de comanda. O papel nao e recibo financeiro. Sem reenvio automatico de impressao incerta. Reimpressao manual de consumo local permanece bloqueada nas rotas genericas; extrato consolidado e recibo ficam na etapa de fechamento.

Cancelamento apenas antes de ENTREGUE; exige cozinha_ciente=true quando houve impressao ou preparo. Bloqueia enquanto existir impressao PENDENTE/EM_PROCESSAMENTO. A confirmacao e responsabilidade do operador (aviso fisico e interrupcao); nao envia ordem automatica de cancelamento a impressora. Registra auditoria. Lock comanda -> pedido -> impressao. A fila de cozinha exibe mesa atual; papel ja emitido conserva mesa original.

Socket /admin: sala atendimento autorizada por mesas.listar/comandas.listar, revalidada com a sessao. Somente sinal sem dados pessoais; clientes refazem consultas autorizadas. Lancamento e mudanca de producao usam outbox persistente; alteracoes de mesa/comanda e cancelamento usam sinal pos-commit e polling de contingencia. Avisos push convencionais nao sao gerados para pedidos locais nesta etapa, pois apontariam para rotas antigas. Nao recuperar automaticamente pedidos criados antes desta etapa para evitar impressao indevida.

Testes escritos, nao executados. Validar migrations, fila Android/legado real, permissao e reconexao socket, concorrencia da fila, cancelamento confirmado e regressao de InfinitePay antes de producao.

## Etapa 5 — fechamento financeiro

Migration 015 cria comandas_fechamentos (uma linha por comanda, chave UUID unica e hash permanente) e comandas_pagamentos (linhas imutaveis). Seed 009: comandas.fechar. Solicitar conta exige consumo positivo, total conciliado e todos os pedidos ativos servidos. Reabrir exige justificativa e ausencia de fechamento. Fechar exige conta aguardando pagamento, versao atual e soma exata em centavos; dinheiro pode ter troco, outras modalidades nao. Ate 20 recebimentos no mesmo fechamento, sem pagamentos parciais persistidos durante atendimento. O operador confirma recebimentos externos; nao inicia cobrancas nem verifica Pix/cartao por provedor. Retentativa da mesma chave/payload/operador retorna comprovante original; outra tentativa na mesma comanda e rejeitada mesmo apos recarregar. Registros financeiros, auditoria e liberacao da mesa ocorrem na mesma transacao. Constraints e triggers impedem fechamento sem conciliacao e edicao de registros finalizados.

API: GET /admin/comandas-metodos-pagamento, GET /admin/comandas/:id/extrato, POST /admin/comandas/:id/solicitar-pagamento, /reabrir e /fechar (prefixo /api/v1). Fechar recebe { chave, versao, pagamentos: [{ metodo_pagamento_id, valor, valor_entregue? }] }, valores em strings decimais. Extrato inclui apenas pedidos nao cancelados e comprovante se recebido. Os pedidos locais continuam com status_pagamento PENDENTE por contrato interno; a fonte financeira e comandas_fechamentos/comandas_pagamentos, nao os pedidos. Integrar relatórios e caixa na etapa seguinte, sem dupla receita. Contas de valor zero com consumo servido exigem regra de cortesia posterior. Estornos, pagamentos parciais persistidos, integracao InfinitePay de comandas e impressao termica de extrato ficam pendentes. Nenhuma operacao em producao.

## Etapa 6 — caixa e relatórios por evento

Migration 016 e seed 010: caixas, caixa_movimentos e quatro permissoes de caixa. Um turno aberto por loja; saldo inicial, sangria/suprimento com chave de retentativa e motivo, conferencia do dinheiro contado, diferenca e justificativa, fechamento imutavel. Abertura, lancamentos e fechamento usam o mesmo advisory lock transacional, antes de consultar o turno; eventos de pagamento aguardam esse lock para atribuir o turno vigente. O fechamento compara o saldo esperado apresentado ao operador com o saldo atual. Horario dos movimentos representa o registro (clock_timestamp); nao e necessariamente o horario de transferencia bancaria.

Captura por triggers transacionais: comanda PAGA gera um movimento por forma de pagamento, com valor liquido do troco; pedidos locais nao sao capturados como venda individual. Pedido tradicional passa de PENDENTE a PAGO e de PAGO a ESTORNADO; usa forma cadastrada no pedido e valor nominal. InfinitePay captura somente o pedido liberado por confirmacao elegivel, como recebimento bruto nominal online, sem taxa/liquidacao/estorno bancario automatizado. Pagamentos continuam funcionando sem caixa aberto e os eventos ficam sem vinculo, consultaveis por periodo. Estorno de pedido cujo recebimento antecede a migration fica sem vinculo e exige conferencia manual. Sem backfill, sem inventar datas de recebimento. Cancelamento operacional nao equivale a estorno.

API /api/v1/admin/caixa: atual, listagem, detalhe, movimentos, fechamento e relatorio por intervalo de ate 366 dias, fuso America/Sao_Paulo. Agrupa por dia, origem, metodo, tipo e vinculo ao turno. Dados de abertura/fechamento e movimentos manuais/comanda registram operador; pagamentos convencionais preservam auditoria existente do pedido e nao recebem operador inferido no ledger. Relatorios legados permanecem com seu contrato anterior (excluem comandas); o novo relatorio de recebimentos inclui todas as modalidades capturadas a partir da migration e nao deve ser somado ao legado. Nenhum recebimento retroativo, PDF de caixa, resumo automatico enviado, estorno de comanda ou conciliacao bancaria foi habilitado. O modulo e opt-in operacional: nao exige caixa aberto para pedidos existentes.

Validar PostgreSQL isolado, concorrencia de abertura/fechamento versus recebimento, devolucao/estorno, relatorios e InfinitePay (incluindo provas inelegiveis), permissao e CSV, antes da producao. Testes escritos, ainda nao executados.

## Etapa 7 — auditoria e homologacao

Migration 017 impede edicao/exclusao de itens e adicionais de consumo local e restringe insercoes a transacao original de lancamento. Registra operador e motivo de recebimento/estorno convencional via contexto transacional da API; eventos anteriores nao sao alterados. As demais modalidades preservam seus contratos. Testes de integracao passam pelo guard oficial de identidade e TLS, e falham fechados quando o opt-in e fornecido sem isolamento comprovado.

Workflow de homologacao sem segredos de producao: lint, testes unitarios e checagem de manifestos; job separado instala PostgreSQL 16 descartavel com TLS e dois bancos distintos, aplica migrations/seeds apenas no TEST e executa integracao. O banco temporario e removido ao final. Ainda e necessario verificar o resultado do workflow antes de merge. A aprovacao de build frontend nao comprova migracao, API real, impressora ou conciliacao financeira em producao.

### Sincronizacao da main durante a homologacao

A main recebeu a seed 006_imagens_cardapio_castro_pires.js durante o desenvolvimento. Preservamos integralmente essa seed e sua posicao, renumerando apenas as cinco seeds de permissoes da feature (nao aplicadas em bancos persistentes por este trabalho) para 007 a 011. Nao renomear sementes ja aplicadas. O ambiente descartavel CI prepara 29 produtos inativos e sem precos, exclusivamente para satisfazer a exigencia de associacao por nome/categoria da seed 006; em banco persistente exige-se catalogo existente e CATALOG_IMAGE_BASE_URL configurada. O db:deploy de banco vazio sem esse catalogo continua bloqueado pela seed de imagens da main; nao contornar em producao. O teste de socket foi atualizado com mock de join/leave e verifica revogacao de acesso a pedidos e entrada em atendimento.
