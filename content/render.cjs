const { chromium } = require('playwright'); const fs=require('fs');
(async () => { const dir=process.argv[2]; const b=await chromium.launch();
 for (const f of fs.readdirSync(dir).filter(x=>x.endsWith('.html'))) { const n=f.slice(0,-5); const story=/_s\d/.test(n);
  const p=await b.newPage({viewport:{width:1080,height:story?1920:1350}}); await p.goto('file://'+dir+'/'+f); await p.evaluate(()=>document.fonts.ready); await p.waitForTimeout(200);
  await p.screenshot({path:dir+'/'+n+'.jpg',type:'jpeg',quality:92}); await p.close(); }
 await b.close(); })();
