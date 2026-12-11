import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import knex from 'knex';

const enabled = process.env.RUN_DB_INTEGRATION === 'true' && Boolean(process.env.DATABASE_TEST_URL) && process.env.DATABASE_TEST_URL !== process.env.DATABASE_URL && process.env.NODE_ENV !== 'production';
const db = enabled ? knex({ client: 'pg', connection: process.env.DATABASE_TEST_URL, pool: { min: 0, max: 2 } }) : null;
afterAll(async () => { await db?.destroy(); });

describe.skipIf(!enabled)('fundacao de mesas e comandas em banco isolado', () => {
  it('protege a ocupacao, permite comandas sem mesa e libera a mesa apos cancelamento', async () => {
    const rollback = new Error('ROLLBACK_TEST_ONLY');
    await expect(db.transaction(async (trx) => {
      const user = await trx('usuarios').where({ ativo: true }).first('id');
      expect(user).toBeTruthy();
      const [mesa] = await trx('mesas').insert({ numero: randomUUID().slice(0, 24) }).returning('id');
      const dados = { mesa_id: mesa.id, aberto_por_usuario_id: user.id };
      const [comanda] = await trx('comandas').insert(dados).returning('*');
      expect(comanda.status).toBe('ABERTA');
      expect(comanda.total).toBe('0.00');
      await expect(trx.transaction((savepoint) => savepoint('comandas').insert(dados))).rejects.toMatchObject({ code: '23505' });
      await expect(trx.transaction((sp) => sp('comandas').where({ id: comanda.id }).update({ status: 'AGUARDANDO_PAGAMENTO' }))).rejects.toMatchObject({ code: '23514' });
      await expect(trx.transaction((savepoint) => savepoint('comandas').insert(dados))).rejects.toMatchObject({ code: '23505' });
      await expect(trx.transaction((savepoint) => savepoint('comandas').where({ id: comanda.id }).update({ status: 'CANCELADA' }))).rejects.toMatchObject({ code: '23514' });
      await trx('comandas').where({ id: comanda.id }).update({
        status: 'CANCELADA', fechado_em: trx.fn.now(),
        fechado_por_usuario_id: user.id, motivo_cancelamento: 'Teste de integridade',
      });
      await trx('comandas').insert(dados);
      await trx('comandas').insert([{ aberto_por_usuario_id: user.id }, { aberto_por_usuario_id: user.id }]);
      throw rollback;
    })).rejects.toBe(rollback);
  });
});
