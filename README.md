# Pulso Social

Agendador + analytics pessoal de **Instagram** (publicar, métricas, comentários) e **X** (só publicar).
Roda inteiro no plano grátis da Cloudflare: um Worker serve o app (PWA), a API, o cron de publicação,
o banco (D1) e a mídia (KV).

```
Celular (PWA) ──► Cloudflare Worker
                   ├─ /            app React (web/dist)
                   ├─ /api/*       API (senha → cookie de sessão)
                   ├─ /auth/*      OAuth Meta e X
                   ├─ /m/:key      mídia pública (o Instagram baixa daqui)
                   ├─ cron 1 min   publica posts vencidos / continua vídeos processando
                   └─ cron 06h     coleta métricas do Instagram
                  D1 (SQLite) · KV (arquivos, em pedaços de 20 MB)
```

## Estrutura

| Pasta | O quê |
|---|---|
| `worker/` | Backend (Hono). `instagram.ts` e `x.ts` falam com as APIs; `publisher.ts` é a máquina de publicação em etapas; `stats.ts` agrega métricas |
| `migrations/` | Esquema do banco D1 |
| `web/` | Front-end React + Vite (PWA) |
| `docs-recon/` | Análise do app Metricool e o mock visual |

## Rodar local

```bash
npm install
cp .dev.vars.example .dev.vars   # edite a senha
npm run db:migrate:local
npm run dev                      # http://localhost:8787
```

Para mexer só no visual com recarga instantânea: `npm run dev:web` (com o `npm run dev` rodando em outro terminal).

## Colocar no ar (uma vez)

1. **Cloudflare**: crie a conta e rode `npx wrangler login`.
2. Banco e storage:
   ```bash
   npx wrangler d1 create pulso          # copie o database_id para o wrangler.toml
   npx wrangler kv namespace create pulso-media   # copie o id para o wrangler.toml
   npm run db:migrate
   ```
3. Primeiro deploy (`npm run deploy`) para descobrir a URL `https://pulso-social.<voce>.workers.dev`.
   Coloque essa URL em `PUBLIC_URL` no `wrangler.toml`.
4. Segredos:
   ```bash
   npx wrangler secret put APP_PASSWORD
   npx wrangler secret put SESSION_SECRET     # qualquer texto longo e aleatório
   npx wrangler secret put META_APP_ID
   npx wrangler secret put META_APP_SECRET
   npx wrangler secret put X_CLIENT_ID
   npx wrangler secret put X_CLIENT_SECRET
   ```
5. **Meta for Developers** (developers.facebook.com): app do tipo *Empresa*, produto *Facebook Login for Business*
   + *Instagram Graph API*. URL de redirecionamento: `PUBLIC_URL/auth/meta/callback`.
   Permissões: `instagram_basic, instagram_content_publish, instagram_manage_insights, instagram_manage_comments,
   pages_show_list, pages_read_engagement, business_management`. Para uso próprio o app pode ficar em
   **modo de desenvolvimento** (você é admin), sem App Review.
6. **X Developer** (console.x.com): cobrança por uso (não há plano grátis), app com *OAuth 2.0*, tipo *Web App (confidential client)*,
   permissão *Read and write*. Callback: `PUBLIC_URL/auth/x/callback`. Defina um limite de gasto no console.
7. `npm run deploy`, abra a URL no celular → **Adicionar à tela inicial** → Ajustes → conectar as contas.

## Limites conhecidos

- **Instagram**: ~100 posts publicados via API a cada 24 h; vídeos de Reels são processados pelo Instagram
  (o post fica "Publicando" até terminar). A API **não** lista quem seguiu/deixou de seguir, só os totais por dia.
- **X**: só publicação, paga por uso (US$ 0,015 por post; US$ 0,20 se tiver link, em dez/2026). O Pulso envia texto, threads,
  até 4 imagens ou 1 vídeo/GIF, em uma ou mais contas. Métricas do X não são coletadas.
- **Upload**: até 95 MB por arquivo (limite de requisição do Workers grátis).
- Métricas aparecem a partir da primeira coleta (logo após conectar e depois todo dia às 06h).

## Threads

1. No app da Meta (developers.facebook.com) → Casos de uso → **Acessar a API do Threads** → Personalizar: marque `threads_basic`, `threads_content_publish`, `threads_manage_insights`, `threads_manage_replies`.
2. Em Configurações do caso de uso, cadastre o callback `https://<seu-worker>/auth/threads/callback` (e o mesmo em desinstalar/excluir).
3. Em **Funções → Testadores do Threads**, adicione cada perfil do Threads e aceite o convite no app do Threads (Configurações → Conta → Permissões do site).
4. Copie o **ID do app do Threads** e a **Chave secreta do app do Threads** e salve como segredos `THREADS_APP_ID` e `THREADS_APP_SECRET`.
5. No Pulso: Ajustes → Threads → Conectar (uma conta por vez; troque o perfil logado no threads.net antes da segunda).
