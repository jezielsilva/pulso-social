// Embute web/dist no Worker (worker/assets.gen.ts) para servir o PWA sem o upload de Static Assets.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const root = 'web/dist';
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const entries = walk(root).map((f) => {
  const path = '/' + relative(root, f).split('\\').join('/');
  return `  ${JSON.stringify(path)}: { type: ${JSON.stringify(types[extname(f)] ?? 'application/octet-stream')}, b64: ${JSON.stringify(readFileSync(f).toString('base64'))} },`;
});
writeFileSync('worker/assets.gen.ts',
  `// Gerado por scripts/embed-assets.mjs — não edite.\nexport const ASSETS: Record<string, { type: string; b64: string }> = {\n${entries.join('\n')}\n};\n`);
console.log(`embed: ${entries.length} arquivos`);
