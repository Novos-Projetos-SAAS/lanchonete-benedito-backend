# Publicar o backend Castro Pires

Confirme que `origin` aponta para `Novos-Projetos-SAAS/lanchonete-benedito-backend` e que o push do `upstream` está desabilitado. Atualize a referência remota, revise os commits e verifique se é possível avançar a `main` por fast-forward.

Com a `main` limpa e validada, execute `git push origin main:main`. No Windows, `publicar-backend.ps1` verifica o destino e a branch antes do push. Se a proteção rejeitar o push direto, use o fluxo de pull request da organização.

Compare o SHA local com a `main` remota e consulte os workflows. A configuração de hospedagem exige autorização e validações próprias.
