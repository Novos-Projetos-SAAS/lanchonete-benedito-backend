const constraint = `ADD CONSTRAINT pedidos_consumo_local_check CHECK (
        (tipo_entrega <> 'CONSUMO_LOCAL' AND comanda_id IS NULL AND cliente_telefone IS NOT NULL
          AND metodo_pagamento_id IS NOT NULL AND metodo_pagamento_nome_snapshot IS NOT NULL)
        OR (tipo_entrega = 'CONSUMO_LOCAL' AND comanda_id IS NOT NULL AND canal_pedido = 'PAINEL'
          AND fluxo_pagamento = 'TRADICIONAL' AND confirmacao_liberacao_id IS NULL
          AND status_pagamento = 'PENDENTE' AND metodo_pagamento_id IS NULL AND metodo_pagamento_nome_snapshot IS NULL
          AND taxa_entrega = 0 AND desconto = 0 AND NOT precisa_troco
          AND endereco_logradouro IS NULL AND endereco_numero IS NULL AND NOT endereco_sem_numero
          AND endereco_bairro IS NULL AND endereco_cidade IS NULL AND endereco_uf IS NULL
          AND endereco_complemento IS NULL AND endereco_referencia IS NULL
          AND status IN ('PENDENTE','EM_PREPARO','PRONTO_PARA_RETIRADA','ENTREGUE','CANCELADO'))
      );`;

export async function up(knex) {
  await knex.raw(`
    ALTER TABLE public.pedidos DROP CONSTRAINT pedidos_consumo_local_check, ${constraint}
    CREATE INDEX pedidos_cozinha_local_idx ON public.pedidos(status, criado_em, id) WHERE comanda_id IS NOT NULL;
    CREATE FUNCTION public.fn_pedido_producao_local_guard()
    RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $guard$
    BEGIN
      IF OLD.comanda_id IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status
        AND NOT (
          (OLD.status = 'PENDENTE' AND NEW.status IN ('EM_PREPARO','CANCELADO'))
          OR (OLD.status = 'EM_PREPARO' AND NEW.status IN ('PRONTO_PARA_RETIRADA','CANCELADO'))
          OR (OLD.status = 'PRONTO_PARA_RETIRADA' AND NEW.status IN ('ENTREGUE','CANCELADO'))
        ) THEN
        RAISE EXCEPTION 'PEDIDO_COMANDA_TRANSICAO_INVALIDA' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $guard$;
    CREATE TRIGGER pedido_producao_local_guard BEFORE UPDATE ON public.pedidos
      FOR EACH ROW EXECUTE FUNCTION public.fn_pedido_producao_local_guard();
  `);
}

export async function down() {
  throw new Error('Rollback bloqueado: preservar historico de producao e impressoes.');
}
