import { ELIGIBLE_ORDERS_VIEW_SQL } from '../sql/reportFunctions.js';

export async function up(knex) {
  await knex.raw(`
    ALTER TABLE public.pedidos
      ADD COLUMN comanda_id bigint REFERENCES public.comandas(id) ON DELETE RESTRICT,
      ALTER COLUMN cliente_telefone DROP NOT NULL,
      ALTER COLUMN metodo_pagamento_id DROP NOT NULL,
      ALTER COLUMN metodo_pagamento_nome_snapshot DROP NOT NULL,
      DROP CONSTRAINT pedidos_entrega_check,
      DROP CONSTRAINT pedidos_endereco_check,
      ADD CONSTRAINT pedidos_entrega_check CHECK (tipo_entrega IN ('ENTREGA','RETIRADA','CONSUMO_LOCAL')),
      ADD CONSTRAINT pedidos_endereco_check CHECK (tipo_entrega <> 'ENTREGA' OR
        (endereco_logradouro IS NOT NULL AND (endereco_numero IS NOT NULL OR endereco_sem_numero = true)
          AND endereco_bairro IS NOT NULL AND endereco_cidade IS NOT NULL AND endereco_uf IS NOT NULL)),
      ADD CONSTRAINT pedidos_consumo_local_check CHECK (
        (tipo_entrega <> 'CONSUMO_LOCAL' AND comanda_id IS NULL AND cliente_telefone IS NOT NULL
          AND metodo_pagamento_id IS NOT NULL AND metodo_pagamento_nome_snapshot IS NOT NULL)
        OR (tipo_entrega = 'CONSUMO_LOCAL' AND comanda_id IS NOT NULL AND canal_pedido = 'PAINEL'
          AND fluxo_pagamento = 'TRADICIONAL' AND confirmacao_liberacao_id IS NULL
          AND status_pagamento = 'PENDENTE' AND metodo_pagamento_id IS NULL AND metodo_pagamento_nome_snapshot IS NULL
          AND taxa_entrega = 0 AND desconto = 0 AND NOT precisa_troco
          AND endereco_logradouro IS NULL AND endereco_numero IS NULL AND NOT endereco_sem_numero
          AND endereco_bairro IS NULL AND endereco_cidade IS NULL AND endereco_uf IS NULL
          AND endereco_complemento IS NULL AND endereco_referencia IS NULL
          AND status IN ('PENDENTE','CANCELADO'))
      );
    CREATE INDEX pedidos_comanda_id_idx ON public.pedidos(comanda_id, id) WHERE comanda_id IS NOT NULL;

    CREATE FUNCTION public.fn_pedido_consumo_local_guard()
    RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $guard$
    DECLARE estado text;
    BEGIN
      IF TG_OP = 'DELETE' THEN
        IF OLD.comanda_id IS NOT NULL THEN
          RAISE EXCEPTION 'PEDIDO_COMANDA_HISTORICO_IMUTAVEL' USING ERRCODE = '23514';
        END IF;
        RETURN OLD;
      END IF;
      IF TG_OP = 'UPDATE' THEN
        IF OLD.comanda_id IS DISTINCT FROM NEW.comanda_id THEN
          RAISE EXCEPTION 'PEDIDO_COMANDA_VINCULO_IMUTAVEL' USING ERRCODE = '23514';
        END IF;
        IF OLD.comanda_id IS NOT NULL AND (
          (to_jsonb(OLD) - ARRAY['status','motivo_cancelamento','cancelado_em','versao','atualizado_em'])
            IS DISTINCT FROM
          (to_jsonb(NEW) - ARRAY['status','motivo_cancelamento','cancelado_em','versao','atualizado_em'])
          OR (OLD.status = 'CANCELADO' AND NEW.status <> 'CANCELADO')
        ) THEN
          RAISE EXCEPTION 'PEDIDO_COMANDA_SNAPSHOT_IMUTAVEL' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END IF;
      IF NEW.comanda_id IS NOT NULL THEN
        SELECT status INTO estado FROM public.comandas WHERE id = NEW.comanda_id FOR UPDATE;
        IF NOT FOUND OR estado <> 'ABERTA' OR NEW.status <> 'PENDENTE' THEN
          RAISE EXCEPTION 'PEDIDO_COMANDA_NAO_ABERTA' USING ERRCODE = '23514';
        END IF;
      END IF;
      RETURN NEW;
    END;
    $guard$;
    CREATE TRIGGER pedido_consumo_local_guard BEFORE INSERT OR UPDATE OR DELETE ON public.pedidos
      FOR EACH ROW EXECUTE FUNCTION public.fn_pedido_consumo_local_guard();

    -- Preserva as colunas da view e isola os relatorios antigos.
    DO $view$
    DECLARE definicao text;
    BEGIN
      SELECT regexp_replace(pg_get_viewdef('public.vw_pedidos_vendas_elegiveis'::regclass, false), ';[[:space:]]*$', '') INTO definicao;
      EXECUTE 'CREATE OR REPLACE VIEW public.vw_pedidos_vendas_elegiveis AS SELECT v.* FROM (' ||
        definicao || ') v WHERE v.tipo_entrega <> ''CONSUMO_LOCAL''';
    END;
    $view$;
  `);
}

export async function down(knex) {
  await knex.raw(`
    LOCK TABLE public.pedidos IN ACCESS EXCLUSIVE MODE;
    DO $guard$
    BEGIN
      IF EXISTS (SELECT 1 FROM public.pedidos WHERE comanda_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Rollback bloqueado: preserve pedidos de consumo local.';
      END IF;
    END;
    $guard$;
    DROP TRIGGER pedido_consumo_local_guard ON public.pedidos;
    DROP FUNCTION public.fn_pedido_consumo_local_guard();
    DROP INDEX public.pedidos_comanda_id_idx;
    ALTER TABLE public.pedidos
      DROP CONSTRAINT pedidos_consumo_local_check,
      DROP CONSTRAINT pedidos_entrega_check,
      DROP CONSTRAINT pedidos_endereco_check,
      DROP COLUMN comanda_id,
      ALTER COLUMN cliente_telefone SET NOT NULL,
      ALTER COLUMN metodo_pagamento_id SET NOT NULL,
      ALTER COLUMN metodo_pagamento_nome_snapshot SET NOT NULL,
      ADD CONSTRAINT pedidos_entrega_check CHECK (tipo_entrega IN ('ENTREGA','RETIRADA')),
      ADD CONSTRAINT pedidos_endereco_check CHECK (tipo_entrega = 'RETIRADA' OR
        (endereco_logradouro IS NOT NULL AND (endereco_numero IS NOT NULL OR endereco_sem_numero = true)
          AND endereco_bairro IS NOT NULL AND endereco_cidade IS NOT NULL AND endereco_uf IS NOT NULL));
  `);
  await knex.raw(ELIGIBLE_ORDERS_VIEW_SQL);
}
