# Associação das imagens do catálogo

Registro histórico da Crepe Mania. Para o Castro Pires, publique as fotos autorizadas pelo painel. A seed 015 está fora da instalação ativa.

A seed versionada `015_imagens_produtos_crepe_mania.js` associa **68 dos 75 produtos** do catálogo inicial. As imagens WebP ficam no repositório frontend, em `public/images/produtos/`. Os quatro refrigerantes de marca e as três barcas aguardam confirmação do cliente; a lista está em `docs/produtos-sem-imagem.md` no frontend.

A seed usa `CATALOG_IMAGE_BASE_URL` para construir URLs absolutas. O domínio confirmado no projeto Vercel é `https://crepe-mania.vercel.app`, usado como padrão. Ela localiza cada produto por **categoria e nome**, atualiza apenas `imagem_url` vazio, preserva URLs manuais, não cria produtos e registra itens ausentes ou duplicados.

Na instalação histórica da Crepe Mania, a seed 015 era registrada em `controle_seeds` com checksum, após publicação dos WebP. As seeds históricas 011, 012 e 015 permanecem imutáveis.
