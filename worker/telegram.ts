// Posts do X saem pelo Telegram: no horário, o bot manda foto + texto pronto e o usuário posta à mão (sem API paga).
import { type Env, type MediaRef, type PostRow, type StepResult, mediaUrl, now } from './env';
import { randomString, sha256b64url } from './auth';
import { readMeta } from './media';
import { X_LIMIT, xLength } from './xtext';

const CHAT_KEY = 'telegram_chat';
const MAX_VIDEO_BY_URL = 20 * 1024 * 1024; // limite do Telegram para baixar vídeo por URL

interface Chat { id: number; name: string }

async function call(env: Env, method: string, body: Record<string, unknown> = {}): Promise<any> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!j.ok) throw Object.assign(new Error(`Telegram: ${j.description ?? `HTTP ${res.status}`}`), { status: res.status });
  return j.result;
}

export async function getChat(env: Env): Promise<Chat | null> {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(CHAT_KEY).first<{ value: string }>();
  return row ? JSON.parse(row.value) : null;
}
export const unlink = (env: Env) => env.DB.prepare('DELETE FROM settings WHERE key=?').bind(CHAT_KEY).run();

const webhookSecret = (env: Env) => sha256b64url(`telegram:${env.SESSION_SECRET}`);

/** Prepara o bot e devolve o link que abre a conversa com o código de conexão. */
export async function startLink(env: Env, base: string) {
  const me = await call(env, 'getMe');
  await call(env, 'setWebhook', { url: `${base}/telegram/webhook`, secret_token: await webhookSecret(env), allowed_updates: ['message'] });
  const state = randomString(16);
  await env.DB.prepare('INSERT INTO oauth_state (state, created_at) VALUES (?, ?)').bind(state, now()).run();
  return `https://t.me/${me.username}?start=${state}`;
}

/** Recebe o /start do bot. Só conecta a conversa que traz um código gerado pelo Pulso. */
export async function handleWebhook(env: Env, secret: string | undefined, update: any) {
  if (!env.TELEGRAM_BOT_TOKEN || secret !== (await webhookSecret(env))) return false;
  const msg = update?.message;
  const code = /^\/start (\S+)$/.exec(msg?.text ?? '')?.[1];
  if (!code || msg.chat?.type !== 'private') return true;
  const ok = await env.DB.prepare('DELETE FROM oauth_state WHERE state=? AND created_at > ? RETURNING state').bind(code, now() - 3600_000).first();
  if (!ok) {
    await call(env, 'sendMessage', { chat_id: msg.chat.id, text: 'Este link expirou. Abra o Pulso em Ajustes → Telegram → Conectar.' });
    return true;
  }
  const chat: Chat = { id: msg.chat.id, name: msg.chat.username ? `@${msg.chat.username}` : msg.chat.first_name ?? 'Telegram' };
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .bind(CHAT_KEY, JSON.stringify(chat)).run();
  await call(env, 'sendMessage', { chat_id: chat.id, text: '✅ Conectado! No horário de cada post do X, eu te mando a foto e o texto prontos por aqui.' });
  return true;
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

async function sendMedia(env: Env, base: string, chat: Chat, media: MediaRef[], caption: string) {
  if (!media.length) return call(env, 'sendMessage', { chat_id: chat.id, text: caption });
  if (media.length > 1) {
    return call(env, 'sendMediaGroup', {
      chat_id: chat.id,
      media: media.map((m, i) => ({ type: 'photo', media: mediaUrl(base, m.key), ...(i === 0 ? { caption } : {}) })),
    });
  }
  const [m] = media;
  const url = mediaUrl(base, m.key);
  if (m.mime.startsWith('video/')) {
    const meta = await readMeta(env, m.key);
    if (!meta) throw Object.assign(new Error('Arquivo de mídia não encontrado'), { status: 400 });
    if (meta.size > MAX_VIDEO_BY_URL || m.mime !== 'video/mp4') {
      return call(env, 'sendMessage', { chat_id: chat.id, text: caption, reply_markup: { inline_keyboard: [[{ text: '⬇️ Baixar vídeo', url }]] } });
    }
    return call(env, 'sendVideo', { chat_id: chat.id, video: url, caption });
  }
  if (m.mime === 'image/gif') return call(env, 'sendAnimation', { chat_id: chat.id, animation: url, caption });
  return call(env, 'sendPhoto', { chat_id: chat.id, photo: url, caption });
}

interface Progress { media?: boolean; texts?: number; first?: string }

/** Envia o kit do post: mídia com o passo a passo e, em mensagem separada, cada texto pronto para copiar. */
export async function publishStep(env: Env, base: string, post: PostRow): Promise<StepResult> {
  const media: MediaRef[] = JSON.parse(post.media);
  const thread: string[] = JSON.parse(post.thread);
  const p: Progress = JSON.parse(post.progress || '{}');
  const invalid = check(post.caption, thread, media);
  if (invalid) return { state: 'failed', error: invalid, retry: false };
  const chat = env.TELEGRAM_BOT_TOKEN ? await getChat(env) : null;
  if (!chat) return { state: 'failed', error: 'Conecte o Telegram em Ajustes para receber os posts do X.', retry: false };

  const texts = [post.caption, ...thread].map((s) => s.trim()).filter(Boolean);
  try {
    if (!p.media) {
      const steps = [
        media.length ? 'Salve a mídia no celular' : null,
        texts.length ? 'Toque em "Postar no X" (ou toque no texto para copiar)' : 'Abra o X e crie o post',
        media.length ? 'Anexe a mídia' : null,
        texts.length > 1 ? 'Publique os outros textos como resposta, na ordem' : null,
        post.paid_partnership ? 'Marque o selo "Parceria paga"' : null,
      ].filter(Boolean).map((s, i) => `${i + 1}. ${s}`);
      const r = await sendMedia(env, base, chat, media, `🕒 Hora de postar no X\n\n${steps.join('\n')}`);
      p.first = String((Array.isArray(r) ? r[0] : r).message_id);
      p.media = true;
    }
    for (let i = p.texts ?? 0; i < texts.length; i++) {
      const text = texts[i];
      await call(env, 'sendMessage', {
        chat_id: chat.id, text,
        entities: [{ type: 'code', offset: 0, length: text.length }], // no celular, um toque copia tudo
        ...(i === 0 ? { reply_markup: { inline_keyboard: [[{ text: '𝕏 Postar no X', url: `https://x.com/intent/post?text=${encodeURIComponent(text)}` }]] } } : {}),
      });
      p.texts = i + 1;
    }
    return { state: 'published', externalId: p.first ?? '' };
  } catch (e) {
    const status = (e as { status?: number }).status;
    return { state: 'failed', error: (e as Error).message, retry: !status || status === 429 || status >= 500, progress: p };
  }
}
