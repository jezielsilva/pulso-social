// Gera carrosséis (JPG 1080x1350) e Reels (MP4 1080x1920) a partir de um JSON.
// Uso: NODE_PATH=$(npm root -g) node content/make.cjs <spec.json> <saida> [id ...]
// Peça: { id, brand:'jc'|'of', kind:'carousel'|'reel', slides:[{ kind:'cover'|'item'|'end', emoji, tag, h, p, list:[], box, src, t }] }
//   h aceita <em>destaque</em>; src = fonte citada no rodapé; t = segundos da cena (só Reel, padrão 3.5).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const { spawn } = require('child_process');
const [spec, out, ...only] = process.argv.slice(2);
const BRAND = path.join(__dirname, 'brand');
const FPS = 30;
const svg = (f) => fs.readFileSync(path.join(BRAND, 'jacatei', f), 'utf8').replace(/<\?xml.*?\?>/, '');
const ofLogo = `<img src="data:image/png;base64,${fs.readFileSync(path.join(BRAND, 'orcafacil/logo.png')).toString('base64')}">`;
const css = { jc: fs.readFileSync(path.join(BRAND, 'jacatei/base.css'), 'utf8'), of: fs.readFileSync(path.join(BRAND, 'orcafacil/of.css'), 'utf8') };
const theme = {
  jc: (k) => (k === 'item' ? { bg: '#FFE4E8', fg: '#12372A', em: '#D92B4B', tag: '#D92B4B', logo: svg('jacatei-logo-claro.svg') } : { bg: '#D92B4B', fg: '#fff', em: '#12372A', tag: '#12372A', logo: svg('jacatei-logo-sobre-goiaba.svg') }),
  of: (k) => (k === 'item' ? { bg: '#F8FAFC', fg: '#0F172A', em: '#168a3c', tag: '#22B852', logo: ofLogo } : { bg: 'linear-gradient(165deg,#0062A4 0%,#2563EB 55%,#0F172A 100%)', fg: '#fff', em: '#4ADE80', tag: '#22B852', logo: ofLogo }),
};
function html(p, s, i) {
  const reel = p.kind === 'reel', t = theme[p.brand](s.kind), big = s.kind !== 'item', T = s.t ?? 3.5;
  const d = (n) => (reel ? `animation:in .45s cubic-bezier(.2,1.3,.4,1) ${0.05 + n * 0.28}s both` : '');
  let n = s.kind === 'cover' ? -0.15 : 0;
  return `<html><head><meta charset="utf8"><style>${css[p.brand]}
  .c{width:1080px;height:${reel ? 1920 : 1350}px;background:${t.bg};color:${t.fg};padding:${reel ? '330px 90px 400px' : '190px 80px 130px'};justify-content:center}
  .top{position:absolute;left:0;right:0;top:${reel ? 255 : 60}px;display:flex;justify-content:${reel || p.brand === 'of' ? 'center' : 'flex-start'};padding:0 80px}
  .top svg{width:280px;height:auto}.top img{height:84px;background:#fff;border-radius:24px;padding:10px 24px;box-sizing:content-box}
  .e{font-size:${reel ? 210 : 150}px;line-height:1.1;margin-bottom:26px}
  .tag{align-self:flex-start;background:${t.tag};color:#fff;font-weight:900;font-size:36px;padding:12px 30px;border-radius:999px;margin-bottom:30px}
  h1{font-size:${big ? (reel ? 122 : 108) : reel ? 98 : 84}px;line-height:1.02}h1 em{font-style:normal;color:${t.em}}
  p{font-size:${reel ? 52 : 44}px;line-height:1.36;margin-top:34px}
  ul{list-style:none;margin-top:36px;display:grid;gap:20px}li{font-size:${reel ? 48 : 42}px;line-height:1.3;font-weight:700;background:${big ? 'rgba(255,255,255,.16)' : '#fff'};border-radius:26px;padding:24px 32px}
  .box{margin-top:36px;background:${big ? 'rgba(255,255,255,.16)' : '#fff'};border-left:12px solid ${t.tag};border-radius:22px;padding:28px 34px;font-size:${reel ? 46 : 40}px;line-height:1.38}
  .src{position:absolute;left:80px;right:${reel ? 80 : 190}px;bottom:${reel ? 300 : 52}px;font-size:${reel ? 32 : 27}px;line-height:1.3;opacity:.75}
  .n{position:absolute;right:70px;bottom:50px;font-weight:800;font-size:30px;opacity:.6}
  .blob{position:absolute;width:760px;height:760px;border-radius:50%;background:currentColor;opacity:.06;right:-260px;top:-180px;${reel ? `animation:drift ${T}s linear both` : ''}}
  .e{${reel ? 'transform-origin:20% 80%' : ''}}
  @keyframes in{from{opacity:0;transform:translateY(70px) scale(.94)}to{opacity:1;transform:none}}
  @keyframes drift{to{transform:translate(-220px,260px) scale(1.25)}}
  @keyframes wig{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg)}}
  </style></head><body><div class="c"><div class="blob"></div><div class="top">${t.logo}</div>
  ${s.emoji ? `<div class="e" style="${reel ? 'animation:wig 1.2s ease-in-out infinite' : ''};align-self:flex-start">${s.emoji}</div>` : ''}
  ${s.tag ? `<div class="tag" style="${d(n++)}">${s.tag}</div>` : ''}<h1 style="${s.kind === 'cover' && i === 0 ? '' : d(n++)}">${s.h}</h1>
  ${s.p ? `<p style="${d(n++)}">${s.p}</p>` : ''}${s.list ? `<ul>${s.list.map((l) => `<li style="${d(n++)}">${l}</li>`).join('')}</ul>` : ''}
  ${s.box ? `<div class="box" style="${d(n++)}">${s.box}</div>` : ''}${s.src ? `<div class="src">Fonte: ${s.src}</div>` : ''}
  ${reel ? '' : `<div class="n">${i + 1}/${p.slides.length}${i + 1 < p.slides.length ? ' →' : ''}</div>`}</div></body></html>`;
}
async function open(b, p, s, i) {
  const pg = await b.newPage({ viewport: { width: 1080, height: p.kind === 'reel' ? 1920 : 1350 } });
  await pg.setContent(html(p, s, i), { waitUntil: 'load' });
  await pg.evaluate(() => document.fonts.ready);
  // avisa quando o texto invade o logo/rodapé ou passa da largura
  const bad = await pg.evaluate(() => {
    document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 3000; });
    const top = document.querySelector('.top').getBoundingClientRect().bottom, src = document.querySelector('.src')?.getBoundingClientRect().top ?? innerHeight - 90;
    return [...document.querySelectorAll('.e,.tag,h1,p,li,.box')].some((e) => { const r = e.getBoundingClientRect(); return r.top < top - 4 || r.bottom > src + 4 || e.scrollWidth > e.clientWidth + 2; });
  });
  if (bad) console.log(`AVISO texto apertado: ${p.id} cena ${i + 1}`);
  return pg;
}
async function make(b, p) {
  if (p.kind === 'carousel') {
    for (const [i, s] of p.slides.entries()) { const pg = await open(b, p, s, i); await pg.screenshot({ path: `${out}/${p.id}_${i + 1}.jpg`, type: 'jpeg', quality: 92 }); await pg.close(); }
    return;
  }
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', `${FPS}`, '-i', '-', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', '-vf', 'scale=1080:1920,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'aac', '-movflags', '+faststart', `${out}/${p.id}.mp4`], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (const [i, s] of p.slides.entries()) {
    const pg = await open(b, p, s, i), N = Math.round((s.t ?? 3.5) * FPS);
    for (let f = 0; f < N; f++) {
      await pg.evaluate((ms) => document.getAnimations().forEach((a) => { a.currentTime = ms; }), (f * 1000) / FPS);
      const jpg = await pg.screenshot({ type: 'jpeg', quality: 90 });
      if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once('drain', r));
    }
    await pg.close();
  }
  ff.stdin.end(); await new Promise((r) => ff.on('close', r));
}
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const items = JSON.parse(fs.readFileSync(spec, 'utf8')).filter((p) => !only.length || only.includes(p.id));
  await Promise.all(items.map(async (p) => { const b = await chromium.launch(); try { await make(b, p); console.log('ok', p.id); } finally { await b.close(); } }));
})();
