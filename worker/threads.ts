// Threads API (graph.threads.net). Login próprio do Threads; token longo de 60 dias, renovado na coleta diária.
import { type Env, type Account, type PostRow, type MediaRef, type StepResult, mediaUrl } from './env';

export const THREADS_SCOPES = 'threads_basic,threads_content_publish,threads_manage_insights,threads_manage_replies';
const API = 'https://graph.threads.net/v1.0';
const MAX_CHARS = 500;
const DAY = 864e5;

class ThreadsError extends Error {
  constructor(message: string, public transient = false) { super(message); }
}

async function call<T = any>(path: string, params: Record<string, string>, method: 'GET' | 'POST' = 'GET'): Promise<T> {
  const url = new URL(path.startsWith('http') ? path : API + path);
  let body: URLSearchParams | undefined;
  if (method === 'GET') Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  else body = new URLSearchParams(params);
  const res = await fetch(url, { method, body });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j.error) {
    const e = j.error ?? {};
    const transient = res.status >= 500 || res.status === 429 || [1, 2, 4, 17, 32, 613].includes(e.code) || e.is_transient === true;
    throw new ThreadsError(e.error_user_msg || e.message || `Threads HTTP ${res.status}`, transient);
  }
  return j as T;
}

export function authUrl(env: Env, base: string, state: string) {
  const u = new URL('https://threads.net/oauth/authorize');
  u.searchParams.set('client_id', env.THREADS_APP_ID!);
  u.searchParams.set('redirect_uri', `${base}/auth/threads/callback`);
  u.searchParams.set('scope', THREADS_SCOPES);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('state', state);
  return u.toString();
}

export async function exchangeCode(env: Env, base: string, code: string) {
  const short = await call<{ access_token: string }>('https://graph.threads.net/oauth/access_token', {
    client_id: env.THREADS_APP_ID!, client_secret: env.THREADS_APP_SECRET!, grant_type: 'authorization_code',
    redirect_uri: `${base}/auth/threads/callback`, code,
  }, 'POST');
  const long = await call<{ access_token: string; expires_in: number }>('https://graph.threads.net/access_token', {
    grant_type: 'th_exchange_token', client_secret: env.THREADS_APP_SECRET!, access_token: short.access_token,
  });
  const me = await call<any>('/me', { fields: 'id,username,name,threads_profile_picture_url', access_token: long.access_token });
  return {
    external_id: me.id as string, username: me.username as string, name: (me.name ?? me.username) as string,
    avatar: (me.threads_profile_picture_url ?? null) as string | null,
    access_token: long.access_token, token_expires_at: Date.now() + long.expires_in * 1000,
  };
}

/** Renova o token longo quando faltam menos de 15 dias (a API só renova tokens com mais de 24 h). */
async function refreshIfNeeded(env: Env, acc: Account) {
  if (acc.token_expires_at && acc.token_expires_at - Date.now() > 15 * DAY) return;
  const t = await call<{ access_token: string; expires_in: number }>('https://graph.threads.net/refresh_access_token', {
    grant_type: 'th_refresh_token', access_token: acc.access_token,
  });
  const exp = Date.now() + t.expires_in * 1000;
  await env.DB.prepare('UPDATE accounts SET access_token=?, token_expires_at=? WHERE id=?').bind(t.access_token, exp, acc.id).run();
  acc.access_token = t.access_token;
  acc.token_expires_at = exp;
}

// ---------- Publicação em etapas: cada parte da sequência = criar container → aguardar → publicar ----------

interface Progress { ids?: string[]; container?: string; children?: string[] }
const isVideo = (m: MediaRef) => m.mime.startsWith('video/');

async function ready(id: string, token: string) {
  const s = await call<{ status: string; error_message?: string }>(`/${id}`, { fields: 'status,error_message', access_token: token });
  if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new ThreadsError(`O Threads recusou a mídia: ${s.error_message ?? s.status}`);
  return s.status === 'FINISHED' || s.status === 'PUBLISHED';
}

export async function publishStep(env: Env, base: string, post: PostRow, acc: Account): Promise<StepResult> {
  const media: MediaRef[] = JSON.parse(post.media);
  const parts = [post.caption, ...(JSON.parse(post.thread) as string[])].map((s) => s.trim());
  const texts = [parts[0], ...parts.slice(1).filter(Boolean)];
  const p: Progress = JSON.parse(post.progress || '{}');
  p.ids ??= [];
  const token = acc.access_token;
  const user = acc.external_id;
  const url = (m: MediaRef) => mediaUrl(base, m.key);

  if (!texts[0] && !media.length) return { state: 'failed', error: 'Post vazio.', retry: false };
  if (texts.some((t) => [...t].length > MAX_CHARS)) return { state: 'failed', error: `Algum post passa de ${MAX_CHARS} caracteres.`, retry: false };
  if (media.length > 20) return { state: 'failed', error: 'O Threads aceita até 20 itens por post.', retry: false };

  try {
    for (let i = p.ids.length; i < texts.length; i++) {
      if (!p.container) {
        const params: Record<string, string> = { access_token: token, text: texts[i] };
        if (i > 0) params.reply_to_id = p.ids[i - 1];
        if (i === 0 && media.length > 1) {
          if (!p.children) {
            p.children = [];
            for (const m of media) {
              const c: Record<string, string> = { is_carousel_item: 'true', access_token: token };
              if (isVideo(m)) { c.media_type = 'VIDEO'; c.video_url = url(m); } else { c.media_type = 'IMAGE'; c.image_url = url(m); }
              p.children.push((await call<{ id: string }>(`/${user}/threads`, c, 'POST')).id);
            }
          }
          for (const c of p.children) if (!(await ready(c, token))) return { state: 'waiting', progress: p };
          params.media_type = 'CAROUSEL';
          params.children = p.children.join(',');
        } else if (i === 0 && media.length === 1) {
          const m = media[0];
          if (isVideo(m)) { params.media_type = 'VIDEO'; params.video_url = url(m); } else { params.media_type = 'IMAGE'; params.image_url = url(m); }
        } else params.media_type = 'TEXT';
        p.container = (await call<{ id: string }>(`/${user}/threads`, params, 'POST')).id;
      }
      if (!(await ready(p.container, token))) return { state: 'waiting', progress: p };
      const pub = await call<{ id: string }>(`/${user}/threads_publish`, { creation_id: p.container, access_token: token }, 'POST');
      p.ids.push(pub.id);
      p.container = undefined;
      p.children = undefined;
    }
    const first = p.ids[0];
    let permalink: string | undefined;
    try { permalink = (await call<{ permalink: string }>(`/${first}`, { fields: 'permalink', access_token: token })).permalink; } catch { /* opcional */ }
    return { state: 'published', externalId: first, permalink };
  } catch (e) {
    const err = e as ThreadsError;
    if (p.ids.length) return { state: 'waiting', progress: p }; // sequência parcial: continua de onde parou
    return { state: 'failed', error: err.message, retry: err.transient };
  }
}

// ---------- Métricas (mesmas tabelas do Instagram; reach não existe no Threads) ----------

function ymd(d: Date, tz: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export async function collectAccount(env: Env, acc: Account) {
  await refreshIfNeeded(env, acc);
  const token = acc.access_token;
  const user = acc.external_id;

  const me = await call<any>('/me', { fields: 'username,name,threads_profile_picture_url', access_token: token });
  await env.DB.prepare('UPDATE accounts SET username=?, name=?, avatar=? WHERE id=?')
    .bind(me.username ?? acc.username, me.name ?? acc.name, me.threads_profile_picture_url ?? acc.avatar, acc.id).run();

  const until = Math.floor(Date.now() / 1000);
  const since = until - 86400;
  const row: Record<string, number | null> = {
    followers: null, follows: null, unfollows: null, reach: null, views: null, interactions: null,
    likes: null, comments: null, shares: null, saves: null, profile_views: null,
  };
  try {
    const r = await call<{ data: any[] }>(`/${user}/threads_insights`, {
      metric: 'views,likes,replies,reposts,quotes,followers_count', since: String(since), until: String(until), access_token: token,
    });
    const v: Record<string, number> = {};
    for (const m of r.data) v[m.name] = m.total_value?.value ?? (m.values ?? []).reduce((s: number, x: any) => s + (x.value ?? 0), 0);
    row.followers = v.followers_count ?? null;
    row.views = v.views ?? null;
    row.likes = v.likes ?? null;
    row.comments = v.replies ?? null;
    row.shares = (v.reposts ?? 0) + (v.quotes ?? 0);
    row.interactions = (v.likes ?? 0) + (v.replies ?? 0) + row.shares;
  } catch (e) { console.warn('threads insights conta', (e as Error).message); }
  const cols = Object.keys(row);
  await env.DB.prepare(
    `INSERT OR REPLACE INTO account_daily (account_id, date, ${cols.join(',')}) VALUES (?, ?, ${cols.map(() => '?').join(',')})`,
  ).bind(acc.id, ymd(new Date(since * 1000), env.TIMEZONE), ...cols.map((k) => row[k])).run();

  const list = await call<{ data: any[] }>(`/${user}/threads`, {
    fields: 'id,text,media_type,permalink,thumbnail_url,media_url,timestamp,is_quote_post', limit: '50', access_token: token,
  });
  const stmts: D1PreparedStatement[] = [];
  for (const m of list.data) {
    const v: Record<string, number> = { views: 0, likes: 0, replies: 0, reposts: 0, quotes: 0, shares: 0 };
    try {
      const ins = await call<{ data: any[] }>(`/${m.id}/insights`, { metric: 'views,likes,replies,reposts,quotes,shares', access_token: token });
      for (const x of ins.data) v[x.name] = x.values?.[0]?.value ?? x.total_value?.value ?? 0;
    } catch { /* posts muito recentes podem não ter métricas */ }
    const shares = v.reposts + v.quotes + v.shares;
    stmts.push(env.DB.prepare(
      `INSERT OR REPLACE INTO post_metrics (external_id, account_id, media_type, product_type, caption, permalink, thumb, posted_at, views, reach, likes, comments, shares, saved, interactions, fetched_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(m.id, acc.id, m.media_type ?? 'TEXT_POST', 'THREADS', (m.text ?? '').slice(0, 500), m.permalink ?? null,
      m.thumbnail_url ?? m.media_url ?? null, Date.parse(m.timestamp), v.views, 0, v.likes, v.replies, shares, 0,
      v.likes + v.replies + shares, Date.now()));
  }
  if (stmts.length) await env.DB.batch(stmts);
}
