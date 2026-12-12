import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/utils/password.js';
import { HomologacaoError } from './homologacaoConfig.mjs';

// Caller must verify the database identity before invoking this routine.
export async function resetHomologacaoAdmin(client, email, setStage = () => {}) {
  setStage('geracao do hash Argon2id');
  const password = 'Aa1!' + randomBytes(24).toString('base64url');
  const hash = await hashPassword(password);
  setStage('inicio da transacao de senha');
  await client.query('BEGIN');
  try {
    setStage('localizacao do administrador');
    const { rows } = await client.query("SELECT u.id FROM public.usuarios u JOIN public.niveis_acesso n ON n.id=u.nivel_acesso_id WHERE u.email=$1 AND u.ativo AND u.deletado_em IS NULL AND n.nome='admin' AND n.ativo FOR UPDATE OF u", [email]);
    if (rows.length !== 1) throw new HomologacaoError('Administrador exclusivo de homologacao nao encontrado.');
    const id = rows[0].id;
    setStage('atualizacao da senha');
    const updated = await client.query('UPDATE public.usuarios SET senha_hash=$1, atualizado_em=now() WHERE id=$2', [hash, id]);
    if (updated.rowCount !== 1) throw new HomologacaoError('Atualizacao do administrador nao confirmada.');
    setStage('revogacao das sessoes');
    await client.query('UPDATE public.sessoes SET revogada_em=now() WHERE usuario_id=$1 AND revogada_em IS NULL', [id]);
    setStage('auditoria da senha');
    await client.query("INSERT INTO public.logs (usuario_id,tipo,acao,descricao,recurso_tipo,recurso_id) VALUES ($1::bigint,'SEGURANCA','HOMOLOGACAO_RESET_ADMIN','Senha de homologacao redefinida no terminal local','usuario',$2::text)", [id, String(id)]);
    setStage('confirmacao da transacao de senha');
    await client.query('COMMIT');
    return password;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}
