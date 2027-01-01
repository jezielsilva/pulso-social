# Conteúdo diário (Já Catei + Orça Fácil)

- `brand/jacatei`: logos SVG + `base.css` (Goiaba #D92B4B, Folha #12372A, Polpa #FFE4E8, Broto #1F8A55; Gabarito/Atkinson).
- `brand/orcafacil`: `of.css` (classes `.c.blue` / `.c.light`, `em` verde #22B852, `.pill`, `.logo img`) + `logo.png`.
- `examples/`: HTMLs de referência (`jc_s*`/`of_s*` story 1080x1920, `jc_c*`/`of_c*` feed 1080x1350).
- Render: copie CSS/logo pra pasta dos HTML e rode `NODE_PATH=$(npm root -g) node content/render.cjs <pasta>` (nome com `_s<n>` = story).
- Agendar: `POST /api/media` (multipart `file`) → `POST /api/posts` `{network:'instagram',type:'story'|'carousel'|'feed'|'reel',account_id,caption,media:[{key,mime}],status:'scheduled',scheduled_at(ms)}`.
- Contas: ja.catei `ec6ed89494ee4a9c`, orcafaciloficial `d9332802993c45b2`.

## Gerador e estado (usar sempre)

- `make.cjs`: gera carrossel (JPG) e Reel (MP4) a partir de JSON, já na identidade das marcas; avisa texto apertado. Formato da peça no topo do arquivo; exemplo em `examples/spec.json`.
- **Site do Já Catei: QUASE PRONTO** (ainda fora do ar). Quando abrir, atualizar esta linha com a URL e a data.
- Formato que funcionou: Reel "Essa roupa branca é transparente?" (30/12/2026): pergunta sobre um produto específico + 3 testes antes de pagar.
- Orça Fácil: todo dado, lei ou curiosidade precisa de fonte oficial lida na hora (Planalto, IBGE, Sebrae, gov.br), citada na arte e na legenda.
