export async function up(knex) {
  await knex.raw(`
    CREATE FUNCTION public.fn_comanda_pendente_guard()
    RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $function$
    DECLARE p public.pedidos%ROWTYPE;
    BEGIN
      IF OLD.tipo <> 'COMANDA' OR OLD.origem <> 'AUTOMATICA' OR OLD.status <> 'PENDENTE'
        OR OLD.envio_iniciado_em IS NOT NULL OR OLD.enviado_em IS NOT NULL
        OR (to_jsonb(OLD) - 'payload_snapshot' - 'atualizado_em')
          IS DISTINCT FROM (to_jsonb(NEW) - 'payload_snapshot' - 'atualizado_em') THEN
        RAISE EXCEPTION 'INFINITEPAY_FILA_IDENTIDADE_IMUTAVEL' USING ERRCODE = '23514';
      END IF;
      SELECT * INTO p FROM public.pedidos WHERE id = OLD.pedido_id FOR UPDATE;
      IF NOT FOUND OR p.fluxo_pagamento <> 'TRADICIONAL' OR p.status <> 'PENDENTE' OR p.status_pagamento <> 'PENDENTE'
        OR NEW.payload_snapshot->>'id' IS DISTINCT FROM p.id::text
        OR NEW.payload_snapshot->>'versao' IS DISTINCT FROM p.versao::text
        OR NEW.payload_snapshot->>'total' IS DISTINCT FROM p.total::text
        OR jsonb_typeof(NEW.payload_snapshot->'itens') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'INFINITEPAY_FILA_IDENTIDADE_IMUTAVEL' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $function$;

    DROP TRIGGER infinitepay_impressao_guard ON public.impressoes;
    CREATE TRIGGER infinitepay_impressao_guard BEFORE INSERT ON public.impressoes
      FOR EACH ROW EXECUTE FUNCTION public.fn_infinitepay_operacional_guard();
    CREATE TRIGGER infinitepay_impressao_update_guard BEFORE UPDATE ON public.impressoes
      FOR EACH ROW WHEN (OLD.payload_snapshot IS NOT DISTINCT FROM NEW.payload_snapshot)
      EXECUTE FUNCTION public.fn_infinitepay_operacional_guard();
    CREATE TRIGGER comanda_pendente_guard BEFORE UPDATE ON public.impressoes
      FOR EACH ROW WHEN (OLD.payload_snapshot IS DISTINCT FROM NEW.payload_snapshot)
      EXECUTE FUNCTION public.fn_comanda_pendente_guard();
  `);
}

export async function down(knex) {
  await knex.raw(`
    DROP TRIGGER comanda_pendente_guard ON public.impressoes;
    DROP TRIGGER infinitepay_impressao_update_guard ON public.impressoes;
    DROP TRIGGER infinitepay_impressao_guard ON public.impressoes;
    DROP FUNCTION public.fn_comanda_pendente_guard();
    CREATE TRIGGER infinitepay_impressao_guard BEFORE INSERT OR UPDATE ON public.impressoes
      FOR EACH ROW EXECUTE FUNCTION public.fn_infinitepay_operacional_guard();
  `);
}
