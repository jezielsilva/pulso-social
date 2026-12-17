import { ASSETS } from './assets.gen';

const cache = new Map<string, Uint8Array>();
const bytes = (path: string) => {
  let b = cache.get(path);
  if (!b) {
    b = Uint8Array.from(atob(ASSETS[path].b64), (c) => c.charCodeAt(0));
    cache.set(path, b);
  }
  return b;
};

/** Serve o PWA embutido; rotas desconhecidas caem no index.html (SPA). */
export function serveStatic(req: Request): Response {
  const { pathname } = new URL(req.url);
  const path = ASSETS[pathname] ? pathname : '/index.html';
  const hashed = path.startsWith('/assets/');
  const nocache = path === '/index.html' || path === '/sw.js';
  return new Response(bytes(path), {
    headers: {
      'content-type': ASSETS[path].type,
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : nocache ? 'no-cache' : 'public, max-age=3600',
    },
  });
}
