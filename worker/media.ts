import type { Env } from './env';

/**
 * Armazenamento de mídia no Workers KV (sem R2). KV aceita até 25 MiB por valor,
 * então cada arquivo é gravado em pedaços de 20 MiB: `<key>#0`, `<key>#1`...
 * O cabeçalho (tipo, tamanho, nº de pedaços) fica em `<key>#m`.
 */
const CHUNK = 20 * 1024 * 1024;

interface Meta { mime: string; size: number; chunks: number }

const part = (key: string, i: number) => `${key}#${i}`;

export async function readMeta(env: Env, key: string): Promise<Meta | null> {
  return env.MEDIA.get<Meta>(`${key}#m`, 'json');
}

/** Grava o stream em pedaços sem carregar o arquivo inteiro na memória. */
export async function putMedia(env: Env, key: string, stream: ReadableStream<Uint8Array>, mime: string, size: number) {
  const reader = stream.getReader();
  let buf = new Uint8Array(CHUNK);
  let fill = 0;
  let idx = 0;
  const flush = async () => {
    const data = buf.slice(0, fill);
    await env.MEDIA.put(part(key, idx), data);
    idx++;
    fill = 0;
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    let off = 0;
    while (off < value.length) {
      const n = Math.min(CHUNK - fill, value.length - off);
      buf.set(value.subarray(off, off + n), fill);
      fill += n;
      off += n;
      if (fill === CHUNK) await flush();
    }
  }
  if (fill > 0 || idx === 0) await flush();
  buf = new Uint8Array(0);
  // o cabeçalho é gravado por último: mídia só fica visível quando completa
  await env.MEDIA.put(`${key}#m`, JSON.stringify({ mime, size, chunks: idx } satisfies Meta));
}

export async function deleteMedia(env: Env, key: string) {
  const meta = await readMeta(env, key);
  const n = meta?.chunks ?? 1;
  await env.MEDIA.delete(`${key}#m`);
  await Promise.all(Array.from({ length: n }, (_, i) => env.MEDIA.delete(part(key, i))));
}

/** Um pedaço (até 20 MiB) do arquivo, para enviar mídia grande sem carregá-la inteira. */
export const getMediaPart = (env: Env, key: string, i: number) => env.MEDIA.get(part(key, i), 'arrayBuffer');

export async function getMediaBuffer(env: Env, key: string): Promise<ArrayBuffer | null> {
  const meta = await readMeta(env, key);
  if (!meta) return null;
  const parts = await Promise.all(Array.from({ length: meta.chunks }, (_, i) => env.MEDIA.get(part(key, i), 'arrayBuffer')));
  const out = new Uint8Array(meta.size);
  let off = 0;
  for (const p of parts) {
    if (!p) return null;
    out.set(new Uint8Array(p), off);
    off += p.byteLength;
  }
  return out.buffer;
}

/** Resposta HTTP com suporte a Range (o Instagram baixa vídeos em partes). */
export async function serveMedia(env: Env, key: string, rangeHeader?: string): Promise<Response | null> {
  const meta = await readMeta(env, key);
  if (!meta) return null;
  const h = new Headers({
    'content-type': meta.mime,
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=31536000, immutable',
    etag: `"${key}"`,
  });

  let start = 0;
  let end = meta.size - 1;
  let partial = false;
  const m = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/);
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), meta.size - 1); }
    else start = Math.max(0, meta.size - Number(m[2]));
    if (start > end || start >= meta.size) {
      h.set('content-range', `bytes */${meta.size}`);
      return new Response(null, { status: 416, headers: h });
    }
    partial = true;
  }

  const first = Math.floor(start / CHUNK);
  const last = Math.floor(end / CHUNK);
  const body = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      for (let i = first; i <= last; i++) {
        const buf = await env.MEDIA.get(part(key, i), 'arrayBuffer');
        if (!buf) { ctrl.error(new Error('pedaço de mídia ausente')); return; }
        const base = i * CHUNK;
        const from = Math.max(start - base, 0);
        const to = Math.min(end - base + 1, buf.byteLength);
        ctrl.enqueue(new Uint8Array(buf, from, to - from));
      }
      ctrl.close();
    },
  });
  h.set('content-length', String(end - start + 1));
  if (partial) h.set('content-range', `bytes ${start}-${end}/${meta.size}`);
  return new Response(body, { status: partial ? 206 : 200, headers: h });
}
