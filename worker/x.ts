// X API v2 — só publicação (cobrada por uso). OAuth 2.0 com PKCE.
import { getMediaBuffer, getMediaPart, readMeta } from './media';
import { X_LIMIT, xLength } from './xtext';
import { type Env, type Account, type PostRow, type MediaRef, type StepResult } from './env';

export const X_SCOPES = 'tweet.read tweet.write users.read media.write offline.access';
const API = 'https://api.x.com/2';

export function authUrl(env: Env, base: string, state: string, challenge: string) {
  const u = new URL('https://x.com/i/oauth2/authorize');
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', env.X_CLIENT_ID);
  u.searchParams.set('redirect_uri', `${base}/auth/x/callback`);
  u.searchParams.set('scope', X_SCOPES);
  u.searchParams.set('state', state);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 'S256');
  return u.toString();
}

async function tokenRequest(env: Env, params: Record<string, string>) {
  const res = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + btoa(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`),
    },
    body: new URLSearchParams({ client_id: env.X_CLIENT_ID, ...params }),
  });
  const j: any = await res.json();
  if (!res.ok) throw new Error(j.error_description || j.error || `X token HTTP ${res.status}`);
  return j as { access_token: string; refresh_token?: string; expires_in: number };
}

export async function exchangeCode(env: Env, base: string, code: string, verifier: string) {
  const t = await tokenRequest(env, { grant_type: 'authorization_code', code, redirect_uri: `${base}/auth/x/callback`, code_verifier: verifier });
  const me = await fetch(`${API}/users/me?user.fields=profile_image_url,name,username`, { headers: { Authorization: `Bearer ${t.access_token}` } });
  const u: any = await me.json();
  if (!me.ok) throw new Error(u.detail || 'Falha ao ler o perfil do X');
  return {
    external_id: u.data.id as string, username: u.data.username as string, name: u.data.name as string,
    avatar: (u.data.profile_image_url ?? null) as string | null,
    access_token: t.access_token, refresh_token: t.refresh_token ?? null, token_expires_at: Date.now() + t.expires_in * 1000,
  };
}

/** Garante token válido (renova 5 min antes de expirar) e persiste o novo par. */
async function freshToken(env: Env, acc: Account) {
  if (acc.token_expires_at && acc.token_expires_at - 300_000 > Date.now()) return acc.access_token;
  if (!acc.refresh_token) throw new Error('Token do X expirou. Reconecte a conta.');
  const t = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: acc.refresh_token });
  const exp = Date.now() + t.expires_in * 1000;
  await env.DB.prepare('UPDATE accounts SET access_token=?, refresh_token=?, token_expires_at=? WHERE id=?')
    .bind(t.access_token, t.refresh_token ?? acc.refresh_token, exp, acc.id).run();
  acc.access_token = t.access_token;
  acc.refresh_token = t.refresh_token ?? acc.refresh_token;
  acc.token_expires_at = exp;
  return t.access_token;
}

/** Lê a resposta da API e transforma falha em erro legível, com o status HTTP. */
async function read(res: Response, what: string): Promise<any> {
  const j: any = await res.json().catch(() => ({}));
  if (res.ok) return j;
  const detail = j.detail || j.errors?.[0]?.message || j.title || `HTTP ${res.status}`;
  const msg = res.status === 402 ? 'Os créditos da API do X acabaram. Recarregue em console.x.com.' : `${what}: ${detail}`;
  throw Object.assign(new Error(msg), { status: res.status });
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const jsonPost = (token: string, body: unknown): RequestInit => ({
  method: 'POST', headers: { ...bearer(token), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const permanent = (msg: string) => Object.assign(new Error(msg), { status: 400 });

async function uploadImage(env: Env, token: string, m: MediaRef) {
  const buf = await getMediaBuffer(env, m.key);
  if (!buf) throw permanent('Arquivo de mídia não encontrado');
  const form = new FormData();
  form.append('media', new Blob([buf], { type: m.mime }));
  form.append('media_category', m.mime === 'image/gif' ? 'tweet_gif' : 'tweet_image');
  const j = await read(await fetch(`${API}/media/upload`, { method: 'POST', headers: bearer(token), body: form }), 'Upload no X falhou');
  return (j.data?.id ?? j.media_id_string) as string;
}

const SEGMENT = 5 * 1024 * 1024; // a API aceita até 8 MB por segmento

interface VideoProgress { id: string; chunk: number; segment: number; finalized?: boolean }
interface Progress { ids?: string[]; video?: VideoProgress }

/**
 * Avança o envio do vídeo: um pedaço do KV (20 MiB) por etapa, depois finaliza e aguarda o X processar.
 * Devolve true quando o vídeo está pronto para entrar no post.
 */
async function videoStep(env: Env, token: string, m: MediaRef, p: Progress): Promise<boolean> {
  const meta = await readMeta(env, m.key);
  if (!meta) throw permanent('Arquivo de mídia não encontrado');
  if (!p.video) {
    const j = await read(await fetch(`${API}/media/upload/initialize`, jsonPost(token, {
      media_type: m.mime, total_bytes: meta.size, media_category: 'tweet_video',
    })), 'Upload no X falhou');
    p.video = { id: j.data.id, chunk: 0, segment: 0 };
  }
  const v = p.video;

  let info: { state?: string; error?: { message?: string } } | undefined;
  if (!v.finalized) {
    if (v.chunk < meta.chunks) {
      const buf = await getMediaPart(env, m.key, v.chunk);
      if (!buf) throw permanent('Arquivo de mídia incompleto');
      let segment = v.segment;
      for (let off = 0; off < buf.byteLength; off += SEGMENT) {
        const form = new FormData();
        form.append('segment_index', String(segment++));
        form.append('media', new Blob([buf.slice(off, off + SEGMENT)], { type: 'application/octet-stream' }));
        await read(await fetch(`${API}/media/upload/${v.id}/append`, { method: 'POST', headers: bearer(token), body: form }), 'Upload no X falhou');
      }
      v.segment = segment;
      v.chunk++;
      if (v.chunk < meta.chunks) return false;
    }
    const j = await read(await fetch(`${API}/media/upload/${v.id}/finalize`, { method: 'POST', headers: bearer(token) }), 'Upload no X falhou');
    v.finalized = true;
    info = j.data?.processing_info;
  } else {
    const j = await read(await fetch(`${API}/media/upload?command=STATUS&media_id=${v.id}`, { headers: bearer(token) }), 'Consulta do vídeo no X falhou');
    info = j.data?.processing_info;
  }
  if (info?.state === 'failed') {
    p.video = undefined; // uma nova tentativa precisa reenviar o arquivo
    throw permanent(`O X recusou o vídeo: ${info.error?.message ?? 'formato não aceito'}`);
  }
  return !info?.state || info.state === 'succeeded';
}

async function tweet(token: string, body: Record<string, unknown>) {
  const j = await read(await fetch(`${API}/tweets`, jsonPost(token, body)), 'O X recusou o post');
  return j.data.id as string;
}

/** Regras do X para um post pronto para sair. Devolve a mensagem de erro ou null. */
export function check(caption: string, thread: string[], media: MediaRef[]): string | null {
  const parts = [caption, ...thread].map((s) => s.trim());
  if (!parts.some(Boolean) && !media.length) return 'Post vazio.';
  if (parts.some((t) => xLength(t) > X_LIMIT)) return `Algum post passa de ${X_LIMIT} caracteres (link conta 23 e emoji conta 2).`;
  if (media.length > 4) return 'O X aceita até 4 imagens por post.';
  if (media.length > 1 && media.some((m) => m.mime.startsWith('video/') || m.mime === 'image/gif')) return 'No X, vídeo ou GIF precisa ir sozinho no post.';
  return null;
}

/** Publica post + thread. Guarda o que já foi feito para não duplicar se falhar no meio. */
export async function publishStep(env: Env, post: PostRow, acc: Account): Promise<StepResult> {
  const media: MediaRef[] = JSON.parse(post.media);
  const thread: string[] = JSON.parse(post.thread);
  const p: Progress = JSON.parse(post.progress || '{}');
  const ids = (p.ids ??= []);
  const invalid = check(post.caption, thread, media);
  if (invalid) return { state: 'failed', error: invalid, retry: false };
  // com mídia, o primeiro post pode ficar sem texto
  const rest = thread.map((s) => s.trim()).filter(Boolean);
  const head = post.caption.trim();
  const parts = head || media.length ? [head, ...rest] : rest;

  try {
    const token = await freshToken(env, acc);
    for (let i = ids.length; i < parts.length; i++) {
      const body: Record<string, unknown> = {};
      if (parts[i]) body.text = parts[i];
      if (post.paid_partnership) body.paid_partnership = true;
      if (i === 0 && media.length) {
        if (media[0].mime.startsWith('video/')) {
          if (!(await videoStep(env, token, media[0], p))) return { state: 'waiting', progress: p };
          body.media = { media_ids: [p.video!.id] };
        } else {
          const mediaIds: string[] = [];
          for (const m of media) mediaIds.push(await uploadImage(env, token, m));
          body.media = { media_ids: mediaIds };
        }
      }
      if (i > 0) body.reply = { in_reply_to_tweet_id: ids[i - 1] };
      ids.push(await tweet(token, body));
    }
    return { state: 'published', externalId: ids[0], permalink: `https://x.com/${acc.username}/status/${ids[0]}` };
  } catch (e) {
    const status = (e as { status?: number }).status;
    const retry = !status || status === 429 || status >= 500;
    if (!retry) p.video = undefined; // republicar manualmente recomeça o envio do vídeo
    return { state: 'failed', error: (e as Error).message, retry, progress: p };
  }
}
