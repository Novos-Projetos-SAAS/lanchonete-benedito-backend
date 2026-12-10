export async function apply(trx, { env, hashPassword }) {
    const nome = env.ADMIN_NAME?.trim();
    const email = env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = env.ADMIN_PASSWORD;
    if (!nome || !email || !password) {
        throw new Error('ADMIN_NAME, ADMIN_EMAIL e ADMIN_PASSWORD sao obrigatorios para o seed inicial.');
    }
    if (nome.length > 120) throw new Error('ADMIN_NAME deve ter no maximo 120 caracteres.');
    if (password.length < 12) throw new Error('ADMIN_PASSWORD deve ter no minimo 12 caracteres.');
    if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) throw new Error('ADMIN_PASSWORD deve conter letra minuscula, maiuscula e numero.');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('ADMIN_EMAIL invalido.');
    const existing = await trx('usuarios').whereRaw('LOWER(email) = ?', [email]).first();
    const level = await trx('niveis_acesso').where({ nome: 'admin', ativo: true }).first();
    if (!level) throw new Error('Nivel admin nao encontrado; execute os seeds em ordem.');
    if (existing) {
        if (String(existing.nivel_acesso_id) !== String(level.id)) throw new Error('ADMIN_EMAIL ja pertence a um usuario que nao e administrador.');
        return;
    }
    const existingAdmin = await trx('usuarios').where({ nivel_acesso_id: level.id }).whereNull('deletado_em').first();
    if (existingAdmin) return;
    await trx('usuarios').insert({
        nivel_acesso_id: level.id,
        nome,
        email,
        senha_hash: await hashPassword(password),
        ativo: true,
    });
}
