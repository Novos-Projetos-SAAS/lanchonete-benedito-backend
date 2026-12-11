import { AppError } from '../utils/AppError.js';
import { sha256, stableHash } from '../utils/crypto.js';

const DAY = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function attemptIdentity(key, userId, recovery = false) {
  const versioned = typeof key === 'string' && key.startsWith('cp2.');
  const invalid = () => new AppError('Informe a chave da tentativa. Atualize a página e tente novamente.', 400, 'IDEMPOTENCY_KEY_REQUIRED');
  if (typeof key !== 'string' || !/^[A-Za-z0-9._:-]{16,200}$/.test(key)) throw invalid();
  if (versioned) {
    const [, timestamp, token, ...rest] = key.split('.');
    if (rest.length || !/^\d{13}$/.test(timestamp) || !UUID.test(token)) throw invalid();
    const age = Date.now() - Number(timestamp);
    if (age < -300000 || age >= DAY) {
      throw new AppError('Tentativa expirada. Confira o pedido antes de iniciar outro.', 409, 'IDEMPOTENCY_EXPIRED');
    }
  } else if (recovery && !UUID.test(key)) {
    throw invalid();
  }
  // O separador não é aceito nas chaves públicas legadas.
  const scope = userId == null ? 'web' : `painel/${userId}`;
  return {
    chave: versioned || userId != null ? `${scope}/${sha256(key)}` : key,
    endpoint: userId == null ? '/api/v1/pedidos' : '/api/v1/admin/pedidos',
    expira_em: new Date(Date.now() + DAY + 300000),
  };
}

export function resolveIdempotency(record, payloadHash) {
  if (record?.estado === 'FALHOU') throw new AppError('Esta tentativa já foi encerrada.', 409, 'IDEMPOTENCY_CLOSED');
  if (!record || record.estado !== 'CONCLUIDO' || !record.resultado_json) {
    throw new AppError('Envio em confirmação. Consulte a tentativa.', 409, 'IDEMPOTENCY_PENDING');
  }
  if (record.payload_hash !== payloadHash) throw new AppError('A chave já foi usada com outro pedido.', 409, 'IDEMPOTENCY_CONFLICT');
  return { ...record.resultado_json, idempotent_replay: true };
}

async function claim(trx, identity, hash, state) {
  const [inserted] = await trx('idempotencia_requisicoes')
    .insert({ ...identity, payload_hash: hash, estado: state })
    .onConflict('chave').ignore().returning('id');
  if (inserted) return { inserted };
  const record = await trx('idempotencia_requisicoes').where({ chave: identity.chave, endpoint: identity.endpoint }).forUpdate().first();
  return { record };
}

export async function createOnce(trx, identity, input, create) {
  const hash = stableHash(input);
  const { inserted, record } = await claim(trx, identity, hash, 'PROCESSANDO');
  if (!inserted) return resolveIdempotency(record, hash);
  const result = await create();
  await trx('idempotencia_requisicoes').where({ id: inserted.id })
    .update({ pedido_id: result.pedido_id, resultado_json: result, estado: 'CONCLUIDO' });
  return result;
}

export async function recoverAttempt(db, key, userId) {
  const identity = attemptIdentity(key, userId, true);
  return db.transaction(async (trx) => {
    // A mesma restrição única aguarda o commit em andamento ou impede que um POST atrasado crie outro pedido.
    const { inserted, record } = await claim(trx, identity, sha256(''), 'FALHOU');
    if (inserted || record?.estado === 'FALHOU') return { estado: 'NAO_RECEBIDO' };
    if (record?.estado !== 'CONCLUIDO' || !record.pedido_id) throw new AppError('Envio em confirmação.', 409, 'IDEMPOTENCY_PENDING');
    const query = trx('pedidos').where({ id: record.pedido_id });
    if (userId != null) query.where({ criado_por_usuario_id: userId, canal_pedido: 'PAINEL' });
    else query.where({ canal_pedido: 'WEB' });
    const order = await query.first('id', 'codigo_acompanhamento', 'status', 'criado_em', 'total');
    if (!order) throw new AppError('Confira o pedido com a loja.', 409, 'IDEMPOTENCY_EXPIRED');
    return { estado: 'CONFIRMADO', pedido_id: order.id, codigo_acompanhamento: order.codigo_acompanhamento, status: order.status, criado_em: order.criado_em, total: order.total };
  });
}
