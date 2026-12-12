import { money } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('comandas_estornos', table => {
    table.bigInteger('comanda_id').primary().references('comanda_id').inTable('comandas_fechamentos').onDelete('RESTRICT');
    table.uuid('chave').notNullable().unique();
    table.bigInteger('caixa_id').notNullable().references('id').inTable('caixas').onDelete('RESTRICT');
    table.bigInteger('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    money(table, 'total');
    table.text('motivo').notNullable();
    table.timestamp('estornado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check('total > 0 AND length(btrim(motivo)) > 0 AND length(motivo) <= 500', [], 'comandas_estornos_valores_check');
  });
  await knex.raw(`
    ALTER TABLE public.caixa_movimentos DROP CONSTRAINT caixa_movimentos_origem_check,
      ADD CONSTRAINT caixa_movimentos_origem_check CHECK (
        valor > 0 AND tipo IN ('RECEBIMENTO','ESTORNO','SANGRIA','SUPRIMENTO') AND (
        (origem = 'CAIXA' AND tipo IN ('SANGRIA','SUPRIMENTO') AND caixa_id IS NOT NULL AND usuario_id IS NOT NULL AND metodo = 'DINHEIRO' AND pedido_id IS NULL AND comanda_pagamento_id IS NULL AND motivo IS NOT NULL AND length(btrim(motivo)) > 0)
        OR (origem = 'COMANDA' AND tipo IN ('RECEBIMENTO','ESTORNO') AND comanda_pagamento_id IS NOT NULL AND pedido_id IS NULL
          AND (tipo <> 'ESTORNO' OR (caixa_id IS NOT NULL AND usuario_id IS NOT NULL AND motivo IS NOT NULL AND length(btrim(motivo)) > 0)))
        OR (origem IN ('ENTREGA','RETIRADA','INFINITEPAY') AND tipo IN ('RECEBIMENTO','ESTORNO') AND pedido_id IS NOT NULL AND comanda_pagamento_id IS NULL)));

    CREATE FUNCTION public.fn_comanda_estorno_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
    DECLARE c public.comandas%ROWTYPE; f public.comandas_fechamentos%ROWTYPE; inicial numeric; esperado numeric; dinheiro numeric;
    BEGIN
      IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'COMANDA_ESTORNO_IMUTAVEL' USING ERRCODE = '23514'; END IF;
      SELECT * INTO c FROM public.comandas WHERE id = NEW.comanda_id FOR UPDATE;
      SELECT * INTO f FROM public.comandas_fechamentos WHERE comanda_id = NEW.comanda_id;
      IF c.status IS DISTINCT FROM 'PAGA' OR f.total IS DISTINCT FROM NEW.total THEN
        RAISE EXCEPTION 'COMANDA_ESTORNO_INVALIDO' USING ERRCODE = '23514';
      END IF;
      PERFORM public.fn_caixa_lock();
      SELECT saldo_inicial INTO inicial FROM public.caixas WHERE id = NEW.caixa_id AND status = 'ABERTO';
      IF NOT FOUND THEN RAISE EXCEPTION 'COMANDA_ESTORNO_CAIXA_FECHADO' USING ERRCODE = '23514'; END IF;
      IF EXISTS (SELECT 1 FROM public.comandas_pagamentos p WHERE p.comanda_id = NEW.comanda_id AND NOT EXISTS (
        SELECT 1 FROM public.caixa_movimentos m WHERE m.chave = 'comanda:' || p.id AND m.tipo = 'RECEBIMENTO' AND m.origem = 'COMANDA'
          AND m.comanda_pagamento_id = p.id AND m.valor = p.valor AND m.metodo = p.metodo_codigo_snapshot)) THEN
        RAISE EXCEPTION 'COMANDA_ESTORNO_SEM_RECEBIMENTO' USING ERRCODE = '23514';
      END IF;
      SELECT COALESCE(sum(valor),0) INTO dinheiro FROM public.comandas_pagamentos WHERE comanda_id = NEW.comanda_id AND metodo_codigo_snapshot = 'DINHEIRO';
      SELECT inicial + COALESCE(sum(CASE WHEN tipo IN ('ESTORNO','SANGRIA') THEN -valor ELSE valor END),0)
      INTO esperado FROM public.caixa_movimentos WHERE caixa_id = NEW.caixa_id AND metodo = 'DINHEIRO' AND origem <> 'INFINITEPAY';
      IF dinheiro > 0 AND dinheiro > esperado THEN RAISE EXCEPTION 'COMANDA_ESTORNO_SALDO_INSUFICIENTE' USING ERRCODE = '23514'; END IF;
      NEW.estornado_em := clock_timestamp();
      RETURN NEW;
    END; $fn$;
    CREATE TRIGGER comanda_estorno_guard BEFORE INSERT OR UPDATE OR DELETE ON public.comandas_estornos FOR EACH ROW EXECUTE FUNCTION public.fn_comanda_estorno_guard();

    CREATE FUNCTION public.fn_caixa_estorno_comanda_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
    BEGIN
      IF NEW.tipo = 'ESTORNO' AND NEW.origem = 'COMANDA' AND NOT EXISTS (
        SELECT 1 FROM public.comandas_pagamentos p JOIN public.comandas_estornos e ON e.comanda_id = p.comanda_id
        WHERE p.id = NEW.comanda_pagamento_id AND NEW.chave = 'comanda-estorno:' || p.id
          AND NEW.caixa_id = e.caixa_id AND NEW.usuario_id = e.usuario_id AND NEW.valor = p.valor
          AND NEW.metodo = p.metodo_codigo_snapshot AND NEW.motivo = e.motivo
      ) THEN RAISE EXCEPTION 'CAIXA_ESTORNO_COMANDA_INVALIDO' USING ERRCODE = '23514'; END IF;
      RETURN NEW;
    END; $fn$;
    CREATE TRIGGER caixa_estorno_comanda_guard BEFORE INSERT ON public.caixa_movimentos FOR EACH ROW EXECUTE FUNCTION public.fn_caixa_estorno_comanda_guard();

    CREATE FUNCTION public.fn_caixa_capturar_estorno_comanda() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
    BEGIN
      INSERT INTO public.caixa_movimentos (caixa_id, chave, tipo, origem, comanda_pagamento_id, usuario_id, metodo, valor, motivo)
        SELECT NEW.caixa_id, 'comanda-estorno:' || p.id, 'ESTORNO', 'COMANDA', p.id, NEW.usuario_id, p.metodo_codigo_snapshot, p.valor, NEW.motivo
        FROM public.comandas_pagamentos p WHERE p.comanda_id = NEW.comanda_id;
      RETURN NEW;
    END; $fn$;
    CREATE TRIGGER caixa_capturar_estorno_comanda AFTER INSERT ON public.comandas_estornos FOR EACH ROW EXECUTE FUNCTION public.fn_caixa_capturar_estorno_comanda();
  `);
}

export async function down() { throw new Error('Rollback bloqueado: preservar estornos financeiros.'); }
