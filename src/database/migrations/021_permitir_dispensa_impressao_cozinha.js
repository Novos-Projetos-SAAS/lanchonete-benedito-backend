const printDispensationGuard = `
      IF OLD.comanda_id IS NOT NULL
        AND OLD.impressao_cozinha_dispensada_em IS DISTINCT FROM NEW.impressao_cozinha_dispensada_em
        AND (
          OLD.impressao_cozinha_dispensada_em IS NOT NULL
          OR NEW.impressao_cozinha_dispensada_em IS NULL
          OR OLD.status NOT IN ('PENDENTE','EM_PREPARO','PRONTO_PARA_RETIRADA')
          OR OLD.status IS DISTINCT FROM NEW.status
        ) THEN
        RAISE EXCEPTION 'PEDIDO_COMANDA_DISPENSA_IMUTAVEL' USING ERRCODE = '23514';
      END IF;
`;

function orderGuard(allowPrintDispensation) {
  const mutableFields = "'status','motivo_cancelamento','cancelado_em','versao','atualizado_em'"
    + (allowPrintDispensation ? ",'impressao_cozinha_dispensada_em'" : '');

  return `
    CREATE OR REPLACE FUNCTION public.fn_pedido_consumo_local_guard()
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
          (to_jsonb(OLD) - ARRAY[${mutableFields}])
            IS DISTINCT FROM
          (to_jsonb(NEW) - ARRAY[${mutableFields}])
          OR (OLD.status = 'CANCELADO' AND NEW.status <> 'CANCELADO')
        ) THEN
          RAISE EXCEPTION 'PEDIDO_COMANDA_SNAPSHOT_IMUTAVEL' USING ERRCODE = '23514';
        END IF;
        ${allowPrintDispensation ? printDispensationGuard : ''}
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
  `;
}

export async function up(knex) {
  await knex.raw(orderGuard(true));
}

export async function down(knex) {
  await knex.raw(orderGuard(false));
}
