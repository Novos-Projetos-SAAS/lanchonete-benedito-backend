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
