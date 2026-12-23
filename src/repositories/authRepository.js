import { getDb } from '../database/connection.js';
import { WAITER_PERMISSIONS } from '../config/constants.js';

export class AuthRepository {
  constructor(db) { this.db = db; }
  get database() { return this.db ?? getDb(); }

  async findUserByEmail(email, trx = this.database) {
    return trx('usuarios as u').join('niveis_acesso as n', 'n.id', 'u.nivel_acesso_id')
      .whereRaw('LOWER(u.email) = LOWER(?)', [email]).whereNull('u.deletado_em')
      .select('u.*', 'n.nome as nivel_nome').first();
  }

  activeUserQuery(id, trx) {
    const permissions = trx('permissoes_usuarios as pu').join('permissoes as p', 'p.id', 'pu.permissao_id')
      .whereColumn('pu.usuario_id', 'u.id').select(trx.raw('json_agg(p.nome)')).as('permissoes');
    return trx('usuarios as u').join('niveis_acesso as n', 'n.id', 'u.nivel_acesso_id')
      .where({ 'u.id': id, 'u.ativo': true, 'n.ativo': true }).whereNull('u.deletado_em')
      .select('u.id', 'u.nome', 'u.email', 'n.nome as nivel', permissions);
  }

  async readUser(query) {
    const user = await query.first();
    if (!user) return null;
    const permissions = user.permissoes ?? [];
    if (user.nivel === 'garcom') permissions.push(...WAITER_PERMISSIONS);
    return { ...user, permissoes: [...new Set(permissions)] };
  }

  findActiveUserWithPermissions(id, trx = this.database) {
    return this.readUser(this.activeUserQuery(id, trx));
  }

  findAuthenticatedUser(id, sessionId) {
    const db = this.database;
    return this.readUser(this.activeUserQuery(id, db)
      .join('sessoes as s', 's.usuario_id', 'u.id')
      .where('s.id', sessionId).whereNull('s.revogada_em').where('s.expira_em', '>', db.fn.now()));
  }

  upgradePasswordHash(userId, previousHash, newHash, trx = this.database) {
    return trx('usuarios')
      .where({ id: userId, senha_hash: previousHash, ativo: true })
      .whereNull('deletado_em')
      .update({ senha_hash: newHash, atualizado_em: trx.fn.now() });
  }

  findUserForPasswordUpdate(userId, trx) {
    return trx('usuarios').where({ id: userId, ativo: true }).whereNull('deletado_em').forUpdate().first();
  }

  updatePasswordHash(userId, passwordHash, trx) {
    return trx('usuarios').where({ id: userId, ativo: true }).whereNull('deletado_em')
      .update({ senha_hash: passwordHash, atualizado_em: trx.fn.now() });
  }

  createSession(data, trx = this.database) { return trx('sessoes').insert(data); }
  findSessionForUpdate(id, trx) { return trx('sessoes').where({ id }).forUpdate().first(); }
  updateSession(id, data, trx = this.database) { return trx('sessoes').where({ id }).update(data); }
  revokeAll(userId, trx = this.database) { return trx('sessoes').where({ usuario_id: userId }).whereNull('revogada_em').update({ revogada_em: trx.fn.now() }); }
}
