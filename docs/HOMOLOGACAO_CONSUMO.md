# Homologação de consumo da lanchonete

## Referência local

O teste comparativo usou o CatalogService de `bc43596` e o candidato em uma rota Express local com repositório simulado. Cinco clientes executaram dez rodadas dentro do TTL. A categoria tinha 100 produtos sintéticos, sem vínculos. As 50 respostas de cada versão foram idênticas, totalizando 390.150 bytes de corpo por versão, sem compressão. A versão anterior fez 50 chamadas ao repositório e a candidata fez uma. Essa medição não estima tráfego mensal, SQL real ou latência em produção.

## Modo econômico

O servidor usa os horários ativos do painel, o fuso America/Sao_Paulo e o modo de funcionamento existente. Não há horário fixo no código. Para feriados, use o fechamento manual e retorne ao automático depois. Abertura manual mantém a cadência normal. O modo econômico não bloqueia pedidos, caixa ou administração.

O backend verifica o próximo limite da agenda em janelas de até cinco minutos. Edições no painel invalidam a leitura local. Outras instâncias podem demorar até cinco minutos para atualizar a cadência. As regras de venda continuam sendo avaliadas dentro da transação. Se não houver painel conectado, os workers consultam o expediente em segundo plano. Falhas ou leituras ausentes mantêm o processamento normal.

Fora do expediente, InfinitePay verifica tentativas, inbox e outbox em uma consulta antes de executar o lote. O Web Push verifica entregas pendentes. Só uma fila confirmada como vazia dispensa o lote. Nenhuma fila é desligada. Não há garantia de suspensão da instância ou redução das horas faturadas.

Com Socket.IO conectado, listas ociosas de mesas e comandas e a lista vazia de pedidos reconciliam em 180 s. Cozinha vazia usa 60 s. Painéis de impressão ociosos com acesso aos eventos usam 90 s para a lista completa e 60 s para o agente Android. O agente de impressão mantém seu próprio fluxo. Na desconexão ou expiração do sinal, a frequência anterior volta automaticamente.

Na homologação, programe uma abertura e um fechamento próximos. Confira os limites de cada turno, inclusive após a meia-noite. Repita com alteração manual, fila pendente, desconexão e tentativa financeira vencida. Compare leituras SQL com filas vazias e com trabalho. Valide o plano das consultas de existência no banco de teste.

## Medição

1. Confirme o serviço e o repositório no painel da Render. Registre o período e a cota em Billing, Monthly Included Usage. Separe banda, horas e minutos de build das métricas de CPU e memória do serviço.
2. Compare a versão anterior e a candidata com a mesma base de teste isolada, catálogo, cinco clientes e duração. Use o mesmo roteiro em repouso e em movimento. Separe aquecimento e reconexões. Compare contagens e bytes no proxy, consultas do PostgreSQL, latência, CPU, memória e erros.
3. Na candidata, defina `RESOURCE_METRICS_ENABLED=true` e `LOG_LEVEL=info`. Consulte `resource_metrics` por minuto e processo. Ordene rotas por bytes, SQL, falhas e tempo médio. Pondere médias pela contagem de requisições. O total SQL inclui workers. O pico HTTP mede requisições simultâneas. A contagem de sockets é instantânea.
4. Bytes representam Content-Length antes do proxy. Excluem streaming, WebSockets e cabeçalhos. Confira Content-Encoding e bytes transferidos no navegador com o cache desativado. Compare com a banda contabilizada pelo provedor. Evite compressão duplicada.

## Critérios de liberação

- Confirme preço, disponibilidade, vínculos, forma de pagamento e horário após edição administrativa. Mantenha um carrinho aberto em outro dispositivo e valide uma venda com dados antigos. O checkout precisa consultar o banco. O cache da API é local por processo. O catálogo dura até 15 s no expediente e até 60 s no modo econômico. Métodos de pagamento duram 15 s e status dura 5 s. Outras instâncias dependem do TTL. Clientes abertos podem manter dados até a próxima consulta.
- Crie pedidos online e de garçom simultâneos. Verifique mesas, comandas, histórico, cozinha, impressão automática e notificações. Desconecte o socket, perca um evento, reconecte e verifique a recuperação sem duplicidade. Teste troca de usuário e permissões.
- Teste pagamento em ambiente autorizado, retorno duplicado, atraso, cancelamento e revisão. Confira liberação única, caixa, sangria, suprimento, fechamento e relatórios. Após ociosidade, o intervalo financeiro sobe de 5 para 10 s e o de push dobra. Valide esses atrasos com a operação.
- Teste reinício durante o processamento e confira filas persistentes. O encerramento forçado ocorre após 25 s. Verifique reconciliação antes de repetir qualquer ação financeira.

## Publicação e reversão

Somente após aceite e autorização, registre as versões publicadas, libere primeiro a API e depois o frontend. Observe um turno de teste. Interrompa em caso de evento perdido sem recuperação, atraso operacional inaceitável, duplicidade, divergência financeira ou regressão de permissões. Restaure primeiro o frontend e depois a API pelas versões registradas. Esta otimização não exige migrations. Preserve banco, filas e auditoria.
