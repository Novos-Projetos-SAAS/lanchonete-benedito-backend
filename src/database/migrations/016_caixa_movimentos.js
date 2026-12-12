import { money } from '../migrationHelpers.js';

export async function up(knex) {
  await knex.schema.createTable('caixas', (table) => {
    table.bigIncrements('id');
    table.uuid('chave').notNullable().unique();
    table.string('status', 15).notNullable().defaultTo('ABERTO');
    table.integer('versao').notNullable().defaultTo(1);
    table.bigInteger('aberto_por').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
    table.bigInteger('fechado_por').references('id').inTable('usuarios').onDelete('RESTRICT');
    table.timestamp('aberto_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('fechado_em', { useTz: true });
    money(table, 'saldo_inicial');
    money(table, 'dinheiro_esperado', { nullable: true });
    money(table, 'dinheiro_contado', { nullable: true });
    table.decimal('diferenca', 12, 2);
    table.text('motivo_diferenca');
    table.check("versao > 0 AND saldo_inicial >= 0 AND ((status = 'ABERTO' AND fechado_por IS NULL AND fechado_em IS NULL AND dinheiro_esperado IS NULL AND dinheiro_contado IS NULL AND diferenca IS NULL AND motivo_diferenca IS NULL) OR (status = 'FECHADO' AND fechado_por IS NOT NULL AND fechado_em IS NOT NULL AND fechado_em >= aberto_em AND dinheiro_esperado IS NOT NULL AND dinheiro_contado IS NOT NULL AND dinheiro_contado >= 0 AND diferenca IS NOT NULL AND diferenca = dinheiro_contado - dinheiro_esperado AND (diferenca = 0 OR (motivo_diferenca IS NOT NULL AND length(btrim(motivo_diferenca)) > 0))))", [], 'caixas_estado_check');
  });
  await knex.raw("CREATE UNIQUE INDEX caixas_um_aberto_idx ON caixas ((1)) WHERE status = 'ABERTO'");
  await knex.schema.createTable('caixa_movimentos', (table) => {
    table.bigIncrements('id');
    table.bigInteger('caixa_id').references('id').inTable('caixas').onDelete('RESTRICT');
    table.string('chave', 160).notNullable().unique();
    table.string('tipo', 20).notNullable();
    table.string('origem', 20).notNullable();
    table.bigInteger('pedido_id').references('id').inTable('pedidos').onDelete('RESTRICT');
    table.bigInteger('comanda_pagamento_id').references('id').inTable('comandas_pagamentos').onDelete('RESTRICT');
    table.bigInteger('usuario_id').references('id').inTable('usuarios').onDelete('RESTRICT');
    table.string('metodo', 100).notNullable();
    money(table, 'valor');
    table.text('motivo');
    table.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index(['caixa_id', 'id'], 'caixa_movimentos_caixa_idx');
    table.index('criado_em', 'caixa_movimentos_data_idx');
    table.check("valor > 0 AND tipo IN ('RECEBIMENTO','ESTORNO','SANGRIA','SUPRIMENTO') AND ((origem = 'CAIXA' AND tipo IN ('SANGRIA','SUPRIMENTO') AND caixa_id IS NOT NULL AND usuario_id IS NOT NULL AND metodo = 'DINHEIRO' AND pedido_id IS NULL AND comanda_pagamento_id IS NULL AND motivo IS NOT NULL AND length(btrim(motivo)) > 0) OR (origem = 'COMANDA' AND tipo = 'RECEBIMENTO' AND comanda_pagamento_id IS NOT NULL AND pedido_id IS NULL) OR (origem IN ('ENTREGA','RETIRADA','INFINITEPAY') AND tipo IN ('RECEBIMENTO','ESTORNO') AND pedido_id IS NOT NULL AND comanda_pagamento_id IS NULL))", [], 'caixa_movimentos_origem_check');
  });
  await knex.raw(`
    CREATE FUNCTION public.fn_caixa_lock() RETURNS void LANGUAGE sql AS $lock$ SELECT pg_advisory_xact_lock(16420, 1); $lock$;
    CREATE FUNCTION public.fn_caixa_aberto() RETURNS bigint LANGUAGE plpgsql AS $fn$
    DECLARE caixa bigint;
    BEGIN
      PERFORM public.fn_caixa_lock();
      SELECT id INTO caixa FROM public.caixas WHERE status = 'ABERTO';
      RETURN caixa;
    END; $fn$;

    CREATE FUNCTION public.fn_caixa_movimento_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
    BEGIN
      IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'CAIXA_MOVIMENTO_IMUTAVEL' USING ERRCODE = '23514'; END IF;
      PERFORM public.fn_caixa_lock();
      IF NEW.caixa_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.caixas WHERE id = NEW.caixa_id AND status = 'ABERTO') THEN
        RAISE EXCEPTION 'CAIXA_NAO_ABERTO' USING ERRCODE = '23514';
      END IF;
      NEW.criado_em := clock_timestamp();
      RETURN NEW;
    END; $fn$;
    CREATE TRIGGER caixa_movimento_guard BEFORE INSERT OR UPDATE OR DELETE ON public.caixa_movimentos FOR EACH ROW EXECUTE FUNCTION public.fn_caixa_movimento_guard();

    CREATE FUNCTION public.fn_caixa_estado_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE esperado numeric;
    BEGIN
      PERFORM public.fn_caixa_lock();
      IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'CAIXA_IMUTAVEL' USING ERRCODE = '23514'; END IF;
      IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'ABERTO' THEN RAISE EXCEPTION 'CAIXA_ESTADO_INICIAL' USING ERRCODE = '23514'; END IF;
        NEW.aberto_em := clock_timestamp();
        RETURN NEW;
      END IF;
      IF OLD.status <> 'ABERTO' OR NEW.status <> 'FECHADO' OR
        ROW(NEW.id, NEW.chave, NEW.saldo_inicial, NEW.aberto_por, NEW.aberto_em) IS DISTINCT FROM ROW(OLD.id, OLD.chave, OLD.saldo_inicial, OLD.aberto_por, OLD.aberto_em) OR NEW.versao <> OLD.versao + 1 THEN
        RAISE EXCEPTION 'CAIXA_TRANSICAO_INVALIDA' USING ERRCODE = '23514';
      END IF;
      SELECT OLD.saldo_inicial + COALESCE(sum(CASE WHEN tipo IN ('ESTORNO','SANGRIA') THEN -valor ELSE valor END),0)
      INTO esperado FROM public.caixa_movimentos WHERE caixa_id = OLD.id AND metodo = 'DINHEIRO' AND origem <> 'INFINITEPAY';
      IF NEW.dinheiro_esperado IS DISTINCT FROM esperado THEN RAISE EXCEPTION 'CAIXA_CONFERENCIA_DIVERGENTE' USING ERRCODE = '23514'; END IF;
      NEW.fechado_em := clock_timestamp();
      RETURN NEW;
    END; $fn$;
    CREATE TRIGGER caixa_estado_guard BEFORE INSERT OR UPDATE OR DELETE ON public.caixas FOR EACH ROW EXECUTE FUNCTION public.fn_caixa_estado_guard();

    CREATE FUNCTION public.fn_caixa_capturar_comanda() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE f public.comandas_fechamentos%ROWTYPE; caixa bigint;
    BEGIN
      IF OLD.status = 'AGUARDANDO_PAGAMENTO' AND NEW.status = 'PAGA' THEN
        caixa := public.fn_caixa_aberto();
        SELECT * INTO f FROM public.comandas_fechamentos WHERE comanda_id = NEW.id;
        INSERT INTO public.caixa_movimentos (caixa_id, chave, tipo, origem, comanda_pagamento_id, usuario_id, metodo, valor)
          SELECT caixa, 'comanda:' || p.id, 'RECEBIMENTO', 'COMANDA', p.id, f.usuario_id, p.metodo_codigo_snapshot, p.valor
          FROM public.comandas_pagamentos p WHERE p.comanda_id = NEW.id;
      END IF;
      RETURN NEW;
    END; $fn$;
    CREATE TRIGGER caixa_capturar_comanda AFTER UPDATE OF status ON public.comandas FOR EACH ROW EXECUTE FUNCTION public.fn_caixa_capturar_comanda();

    CREATE FUNCTION public.fn_caixa_capturar_pedido() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE metodo_codigo text; origem_codigo text; caixa bigint; anterior public.caixa_movimentos%ROWTYPE;
    BEGIN
      IF NEW.comanda_id IS NOT NULL OR NEW.total = 0 OR OLD.status_pagamento = NEW.status_pagamento THEN RETURN NEW; END IF;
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
        INSERT INTO public.caixa_movimentos (caixa_id, chave, tipo, origem, pedido_id, metodo, valor)
          VALUES (caixa, 'pedido:' || NEW.id || ':pago', 'RECEBIMENTO', origem_codigo, NEW.id, COALESCE(metodo_codigo,'DESCONHECIDO'), NEW.total);
      ELSIF OLD.status_pagamento = 'PAGO' AND NEW.status_pagamento = 'ESTORNADO' AND NEW.fluxo_pagamento = 'TRADICIONAL' THEN
        caixa := public.fn_caixa_aberto();
        SELECT * INTO anterior FROM public.caixa_movimentos WHERE chave = 'pedido:' || NEW.id || ':pago';
        IF anterior.id IS NOT NULL THEN
          INSERT INTO public.caixa_movimentos (caixa_id, chave, tipo, origem, pedido_id, metodo, valor)
            VALUES (caixa, 'pedido:' || NEW.id || ':estorno', 'ESTORNO', anterior.origem, NEW.id, anterior.metodo, anterior.valor);
        ELSE
          SELECT codigo INTO metodo_codigo FROM public.metodos_pagamento WHERE id = NEW.metodo_pagamento_id;
          INSERT INTO public.caixa_movimentos (chave, tipo, origem, pedido_id, metodo, valor, motivo)
            VALUES ('pedido:' || NEW.id || ':estorno', 'ESTORNO', NEW.tipo_entrega, NEW.id, COALESCE(metodo_codigo,'DESCONHECIDO'), NEW.total, 'Recebimento anterior ao controle de caixa; revisar separadamente');
        END IF;
      END IF;
      RETURN NEW;
    END; $fn$;
    CREATE TRIGGER caixa_capturar_pedido AFTER UPDATE OF status_pagamento ON public.pedidos FOR EACH ROW EXECUTE FUNCTION public.fn_caixa_capturar_pedido();
  `);
}
export async function down() { throw new Error('Rollback bloqueado: preservar registros financeiros do caixa.'); }
