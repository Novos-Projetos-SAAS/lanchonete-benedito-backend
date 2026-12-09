$ErrorActionPreference = 'Stop'
$destino = 'https://github.com/Novos-Projetos-SAAS/lanchonete-benedito-backend'

Push-Location -LiteralPath $PSScriptRoot
try {
    $fetchUrl = & git remote get-url origin
    if ($LASTEXITCODE -ne 0) { throw 'Configure o origin do backend Benedito.' }
    $pushUrls = @(& git remote get-url --push --all origin)
    if ($LASTEXITCODE -ne 0) { throw 'Confira a URL de push do origin.' }
    $urls = @($fetchUrl) + $pushUrls
    $urls = @($urls | ForEach-Object { $_ -replace '^git@github.com:', 'https://github.com/' -replace '\.git$', '' })
    if ($urls.Count -ne 2 -or @($urls | Where-Object { $_ -ne $destino }).Count) {
        throw 'O origin precisa apontar exclusivamente para o backend Benedito.'
    }

    $branch = & git branch --show-current
    $status = & git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $branch -ne 'main' -or $status) {
        throw 'Publique apenas a branch main validada, com a árvore de trabalho limpa.'
    }

    & git push origin main:main
    if ($LASTEXITCODE -ne 0) { throw 'Push rejeitado. Confira autenticação, proteção e divergências da main.' }

    Write-Host "PUBLICADO: $destino"
} finally {
    Pop-Location
}
