# Checklist de liberação — atendimento e caixa

**Estado: candidato à homologação, não autorizado para produção.** A branch feat/comandas não deve ser mesclada ou publicada automaticamente. Os testes usam PostgreSQL descartável, não credenciais de produção. Consulte também BACKUP.md e HOMOLOGACAO_LOCAL.md.

## Funcionalidades e decisões

- Cancelamento parcial: apenas pedido pendente sem impressão registrada. O lançamento original é cancelado e mantido; outro contém a quantidade restante com preços e complementos históricos. O cancelamento integral usa o fluxo existente. Pedido em produção ou impresso exige procedimento da cozinha.
- Estorno integral: somente comanda paga, caixa aberto, autorização de fechamento de comanda e movimentação de caixa, motivo e confirmação de devolução. Registra saída pelos meios originais; não devolve Pix/cartão no provedor. Não reabre a comanda. Nunca excluir recebimentos.
- Relatórios: dias em America/Sao_Paulo; receitas por evento financeiro, não por data de pedido; recebimentos externos ao turno separados; composição reconciliada ou marcada sem composição. Limite de 5.000 grupos por relatório detalhado; reduzir período se necessário. PDF e CSV são gerados sob demanda. Taxa de entrega não é somada novamente.
- Impressão: PDF térmico 58/80 mm não fiscal, impressão manual no visualizador a 100%. Não muda filas automáticas nem certifica compatibilidade com impressora física.

## Homologação antes da publicação

- [ ] Confirmar CI dos dois SHAs candidatos: lint, testes, build, segurança de dependências e PostgreSQL descartável.
- [ ] Em homologação local executar migration 018 com o comando protegido; validar login, catálogo, pedidos públicos e tradicionais, mesas, comandas e caixa.
- [ ] Dois operadores: lançar, cancelar e pagar a mesma comanda simultaneamente; conferir só uma operação efetiva. Repetir sangria e estorno com mesma chave; conferir razão e operador. Interromper rede após envio, recarregar e conferir extrato antes de tentar novamente. Testar também outra aba e troca de usuário.
- [ ] Estorno: pagamento misto, saldo insuficiente de dinheiro, ausência de caixa, dupla tentativa e comanda já estornada. Conferir relatório líquido e preservação do comprovante original.
- [ ] Fechar turno com diferença positiva e negativa, justificar, comparar os totais de tela, CSV, PDF e saldo físico.
- [ ] Conferir layout de PDF em papel A4 e bobinas 58/80; testar impressão física, margens e corte, sem duplicar fila.
- [ ] Testar checkout público, retirada, delivery, taxa, pagamentos tradicionais, InfinitePay em ambiente permitido pelo provedor e notificações. Não usar transação real sem autorização.
- [ ] Conferir permissões com usuário limitado, sessão expirada, CSRF inválido, acesso de leitura e escrita, e logs sem segredos.
- [ ] Avaliar tempo de resposta em dados representativos, concorrência de operadores e intervalos extensos; não inferir capacidade de produção a partir do banco descartável.

## Preparação da produção — ação separada

1. Identificar projetos e banco de produção exclusivamente por configuração autorizada. Fixar os dois SHAs revisados. Não usar conexão de homologação.
2. Conferir somente leitura o histórico de knex_migrations, controle_seeds e estado do caixa. Exigir prefixo reconhecido e checksums válidos. Verificar versões das migrations de main antes de definir o percurso de atualização.
3. Validar backup recente, integridade do arquivo e restauração em cópia isolada; executar ensaio da cadeia pendente nessa cópia e comparar contagens, pedidos, pagamentos, comandas, movimentos e saldos anteriores. O workflow de backup existente não substitui um teste de restauração.
4. Definir janela sem atendimento, suspender novos pedidos e finalizar operações em andamento. Registrar totais de referência e monitorar jobs/webhooks pendentes. Preparar plano de retorno, credenciais e responsáveis sem expor segredos.
5. Somente após autorização de publicação, aplicar migrations e seeds pendentes pelo procedimento revisado (sem recriar banco), atualizar backend primeiro e frontend compatível logo depois. Não executar homologacao:migrate em produção. Conferir healthcheck, logs e fluxos de fumaça, antes de reabrir.
6. Se houver inconsistência, interromper novas operações, manter evidências e reconciliar. Não executar rollback destrutivo de migrations financeiras. A restauração de backup pode perder operações posteriores; exigir decisão explícita e conciliação antes de restaurar.

Aprovação final depende dos itens assinalados, evidências e autorização do responsável. Não há deploy, alteração de configuração nem backup de produção realizado por este checklist.

O código da branch main consultado contém migrations 001 a 011. A CI ensaia o avanço 011 → 017 → 018 com registros tradicionais e financeiros sintéticos; isso não comprova o estado do banco de produção nem substitui restaurar e testar uma cópia representativa.
