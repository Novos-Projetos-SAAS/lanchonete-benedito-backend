import { money } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('comandas_fechamentos', (table) => {
    table.bigInteger('comanda_id').primary().references('id').inTable('comandas').onDelete('RESTRICT');
    table.uuid('chave').notNullable().unique();
    table.string('payload_hash', 64).notNullable();
    table.bigInteger('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    money(table, 'total');
    table.string('mesa_numero_snapshot', 30);
    table.timestamp('recebido_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index('recebido_em', 'comandas_fechamentos_recebido_idx');
    table.check("total > 0 AND payload_hash ~ '^[a-f0-9]{64}$'", [], 'comandas_fechamentos_valores_check');
  });
  await knex.schema.createTable('comandas_pagamentos', (table) => {
    table.bigIncrements('id');
    table.bigInteger('comanda_id').notNullable().references('comanda_id').inTable('comandas_fechamentos').onDelete('RESTRICT');
    table.bigInteger('metodo_pagamento_id').notNullable().references('id').inTable('metodos_pagamento').onDelete('RESTRICT');
    table.string('metodo_codigo_snapshot', 40).notNullable();
    table.string('metodo_nome_snapshot', 100).notNullable();
    money(table, 'valor');
    money(table, 'valor_entregue');
    money(table, 'troco');
    table.index('comanda_id');
    table.check("valor > 0 AND valor_entregue >= valor AND troco = valor_entregue - valor AND (metodo_codigo_snapshot = 'DINHEIRO' OR troco = 0) AND metodo_codigo_snapshot IN ('PIX','DINHEIRO','CREDITO','DEBITO')", [], 'comandas_pagamentos_valores_check');
  });
  await knex.raw(`
    CREATE FUNCTION public.fn_comanda_recebimento_guard()
    RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $guard$
    DECLARE estado text;
    BEGIN
      IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'COMANDA_RECEBIMENTO_IMUTAVEL' USING ERRCODE = '23514'; END IF;
      SELECT status INTO estado FROM public.comandas WHERE id = NEW.comanda_id FOR UPDATE;
      IF estado IS DISTINCT FROM 'AGUARDANDO_PAGAMENTO' THEN
        RAISE EXCEPTION 'COMANDA_NAO_AGUARDA_PAGAMENTO' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $guard$;
    CREATE TRIGGER comanda_fechamento_guard BEFORE INSERT OR UPDATE OR DELETE ON public.comandas_fechamentos FOR EACH ROW EXECUTE FUNCTION public.fn_comanda_recebimento_guard();
    CREATE TRIGGER comanda_pagamento_guard BEFORE INSERT OR UPDATE OR DELETE ON public.comandas_pagamentos FOR EACH ROW EXECUTE FUNCTION public.fn_comanda_recebimento_guard();

    CREATE FUNCTION public.fn_comanda_financeiro_guard()
    RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $guard$
    DECLARE f public.comandas_fechamentos%ROWTYPE; soma numeric; consumo numeric;
    BEGIN
      IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'ABERTA' THEN RAISE EXCEPTION 'COMANDA_ESTADO_INICIAL_INVALIDO' USING ERRCODE = '23514'; END IF;
        RETURN NEW;
      END IF;
      IF OLD.status IN ('PAGA','CANCELADA') AND NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION 'COMANDA_FINALIZADA_IMUTAVEL' USING ERRCODE = '23514';
      END IF;
      IF OLD.status = 'AGUARDANDO_PAGAMENTO' AND (NEW.total IS DISTINCT FROM OLD.total OR NEW.mesa_id IS DISTINCT FROM OLD.mesa_id) THEN
        RAISE EXCEPTION 'COMANDA_CONSUMO_CONGELADO' USING ERRCODE = '23514';
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF NOT ((OLD.status = 'ABERTA' AND NEW.status IN ('AGUARDANDO_PAGAMENTO','CANCELADA')) OR
                (OLD.status = 'AGUARDANDO_PAGAMENTO' AND NEW.status IN ('ABERTA','PAGA'))) THEN
          RAISE EXCEPTION 'COMANDA_TRANSICAO_INVALIDA' USING ERRCODE = '23514';
        END IF;
        IF NEW.status IN ('AGUARDANDO_PAGAMENTO','PAGA') THEN
          SELECT COALESCE(sum(total),0) INTO consumo FROM public.pedidos WHERE comanda_id = NEW.id AND status <> 'CANCELADO';
          IF consumo <> NEW.total OR consumo <= 0 OR EXISTS (SELECT 1 FROM public.pedidos WHERE comanda_id = NEW.id AND status NOT IN ('ENTREGUE','CANCELADO')) THEN
            RAISE EXCEPTION 'COMANDA_CONSUMO_NAO_CONCILIADO' USING ERRCODE = '23514';
          END IF;
        END IF;
        IF NEW.status = 'PAGA' THEN
          SELECT * INTO f FROM public.comandas_fechamentos WHERE comanda_id = NEW.id;
          SELECT COALESCE(sum(valor),0) INTO soma FROM public.comandas_pagamentos WHERE comanda_id = NEW.id;
          IF f.comanda_id IS NULL OR f.total <> NEW.total OR soma <> NEW.total OR f.usuario_id IS DISTINCT FROM NEW.fechado_por_usuario_id OR f.recebido_em IS DISTINCT FROM NEW.fechado_em THEN
            RAISE EXCEPTION 'COMANDA_RECEBIMENTO_NAO_CONCILIADO' USING ERRCODE = '23514';
          END IF;
        ELSIF EXISTS (SELECT 1 FROM public.comandas_fechamentos WHERE comanda_id = NEW.id) THEN
          RAISE EXCEPTION 'COMANDA_RECEBIMENTO_EXISTENTE' USING ERRCODE = '23514';
        END IF;
      END IF;
      RETURN NEW;
    END;
    $guard$;
    CREATE TRIGGER comanda_financeiro_guard BEFORE INSERT OR UPDATE ON public.comandas FOR EACH ROW EXECUTE FUNCTION public.fn_comanda_financeiro_guard();

    CREATE FUNCTION public.fn_comanda_fechamento_commit_guard()
    RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $guard$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM public.comandas WHERE id = NEW.comanda_id AND status = 'PAGA') THEN
        RAISE EXCEPTION 'COMANDA_RECEBIMENTO_SEM_FECHAMENTO' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $guard$;
    CREATE CONSTRAINT TRIGGER comanda_fechamento_commit_guard AFTER INSERT ON public.comandas_fechamentos
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_comanda_fechamento_commit_guard();
  `);
}

export async function down() {
  throw new Error('Rollback bloqueado: preservar recebimentos e trilha financeira.');
}
