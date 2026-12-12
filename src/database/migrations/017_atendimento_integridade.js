export async function up(knex) {
  await knex.raw(`
    ALTER TABLE public.pedidos ADD COLUMN comanda_lancamento_xid text;
    CREATE FUNCTION public.fn_comanda_lancamento_xid() RETURNS trigger
    LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
    BEGIN
      NEW.comanda_lancamento_xid := CASE WHEN NEW.comanda_id IS NOT NULL THEN pg_current_xact_id()::text ELSE NULL END;
      RETURN NEW;
    END; $fn$;
    CREATE TRIGGER comanda_lancamento_xid BEFORE INSERT ON public.pedidos FOR EACH ROW EXECUTE FUNCTION public.fn_comanda_lancamento_xid();

    CREATE FUNCTION public.fn_comanda_item_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
    DECLARE ids bigint[] := ARRAY[]::bigint[]; pedido public.pedidos%ROWTYPE;
    BEGIN
      IF TG_TABLE_NAME = 'itens_pedido' THEN
        IF TG_OP <> 'INSERT' THEN ids := array_append(ids, OLD.pedido_id); END IF;
        IF TG_OP <> 'DELETE' THEN ids := array_append(ids, NEW.pedido_id); END IF;
      ELSE
        IF TG_OP <> 'INSERT' THEN ids := array_append(ids, (SELECT pedido_id FROM public.itens_pedido WHERE id = OLD.item_pedido_id)); END IF;
        IF TG_OP <> 'DELETE' THEN ids := array_append(ids, (SELECT pedido_id FROM public.itens_pedido WHERE id = NEW.item_pedido_id)); END IF;
      END IF;
      FOR pedido IN SELECT * FROM public.pedidos WHERE id = ANY(ids) AND comanda_id IS NOT NULL ORDER BY id FOR UPDATE LOOP
        IF TG_OP <> 'INSERT' OR pedido.comanda_lancamento_xid IS DISTINCT FROM pg_current_xact_id()::text OR pedido.status <> 'PENDENTE' THEN
          RAISE EXCEPTION 'COMANDA_ITEM_SNAPSHOT_IMUTAVEL' USING ERRCODE = '23514';
        END IF;
      END LOOP;
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END; $fn$;
    CREATE TRIGGER comanda_item_snapshot_guard BEFORE INSERT OR UPDATE OR DELETE ON public.itens_pedido FOR EACH ROW EXECUTE FUNCTION public.fn_comanda_item_snapshot_guard();
    CREATE TRIGGER comanda_adicional_snapshot_guard BEFORE INSERT OR UPDATE OR DELETE ON public.itens_pedido_adicionais FOR EACH ROW EXECUTE FUNCTION public.fn_comanda_item_snapshot_guard();

    CREATE OR REPLACE FUNCTION public.fn_caixa_capturar_pedido() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE metodo_codigo text; origem_codigo text; caixa bigint; anterior public.caixa_movimentos%ROWTYPE; operador bigint; motivo_operacao text;
    BEGIN
      IF NEW.comanda_id IS NOT NULL OR NEW.total = 0 OR OLD.status_pagamento = NEW.status_pagamento THEN RETURN NEW; END IF;
      IF NEW.fluxo_pagamento = 'TRADICIONAL' THEN
        operador := NULLIF(current_setting('benedito.caixa_operador_id', true), '')::bigint;
        motivo_operacao := NULLIF(current_setting('benedito.caixa_motivo', true), '');
      END IF;
      IF NEW.status_pagamento = 'PAGO' AND OLD.status_pagamento = 'PENDENTE' THEN
        IF NEW.fluxo_pagamento = 'INFINITEPAY' THEN
          SELECT CASE lower(t.capture_method) WHEN 'pix' THEN 'PIX_ONLINE' WHEN 'credit_card' THEN 'CREDITO_ONLINE' END INTO metodo_codigo
          FROM public.infinitepay_confirmacoes c JOIN public.infinitepay_transacoes t ON t.id = c.transacao_id
          WHERE c.id = NEW.confirmacao_liberacao_id AND c.pedido_id = NEW.id AND c.elegivel;
          IF metodo_codigo IS NULL THEN RETURN NEW; END IF;
          origem_codigo := 'INFINITEPAY';
        ELSE
          SELECT codigo INTO metodo_codigo FROM public.metodos_pagamento WHERE id = NEW.metodo_pagamento_id;
          origem_codigo := NEW.tipo_entrega;
        END IF;
        caixa := public.fn_caixa_aberto();
        INSERT INTO public.caixa_movimentos (caixa_id, chave, tipo, origem, pedido_id, usuario_id, metodo, valor, motivo)
          VALUES (caixa, 'pedido:' || NEW.id || ':pago', 'RECEBIMENTO', origem_codigo, NEW.id, operador, COALESCE(metodo_codigo,'DESCONHECIDO'), NEW.total, motivo_operacao);
      ELSIF OLD.status_pagamento = 'PAGO' AND NEW.status_pagamento = 'ESTORNADO' AND NEW.fluxo_pagamento = 'TRADICIONAL' THEN
        caixa := public.fn_caixa_aberto();
        SELECT * INTO anterior FROM public.caixa_movimentos WHERE chave = 'pedido:' || NEW.id || ':pago';
        IF anterior.id IS NOT NULL THEN
          INSERT INTO public.caixa_movimentos (caixa_id, chave, tipo, origem, pedido_id, usuario_id, metodo, valor, motivo)
            VALUES (caixa, 'pedido:' || NEW.id || ':estorno', 'ESTORNO', anterior.origem, NEW.id, operador, anterior.metodo, anterior.valor, motivo_operacao);
        ELSE
          SELECT codigo INTO metodo_codigo FROM public.metodos_pagamento WHERE id = NEW.metodo_pagamento_id;
          INSERT INTO public.caixa_movimentos (chave, tipo, origem, pedido_id, usuario_id, metodo, valor, motivo)
            VALUES ('pedido:' || NEW.id || ':estorno', 'ESTORNO', NEW.tipo_entrega, NEW.id, operador, COALESCE(metodo_codigo,'DESCONHECIDO'), NEW.total, concat_ws(' - ', 'Recebimento anterior ao controle de caixa; revisar separadamente', motivo_operacao));
        END IF;
      END IF;
      RETURN NEW;
    END; $fn$;

  `);
}
export async function down() { throw new Error('Rollback bloqueado: preservar integridade dos snapshots e recebimentos.'); }
