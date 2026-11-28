// Screenshot a crowded late-game map at a given viewport. Usage: node scripts/mapshot.mjs name W H
import { chromium } from 'playwright';
const [, , name = 'map', W = '1440', H = '900'] = process.argv;
const b = await chromium.launch({ executablePath: '/usr/bin/chromium' });
const p = await b.newPage({ viewport: { width: +W, height: +H } });
await p.goto('http://localhost:4173/'); await p.waitForTimeout(300);
await p.fill('#seedIn', '4242'); await p.uncheck('#tutIn'); await p.click('#goBtn');
await p.evaluate(() => {
  const lv = window.lv, g = lv.game;
  g.state.cash = 200; lv.runner.autoPause = false;
  const builds = [['gas','fernhollow'],['solar','sunnyflats'],['wind','sunnyflats'],['battery','sunnyflats'],['wind','windyridge'],['wind','windyridge'],['solar','windyridge'],['nuclear','gullcove'],['wind','gullcove'],['battery','gullcove'],['hydro','otterfalls'],['hydro','upperfell'],['pumped','upperfell'],['battery','upperfell']];
  for (const [type,node] of builds) g.act({ kind: 'build', type, node });
  for (let i = 0; i < 576 * 9; i++) { g.state.cash = 200; g.state.approval = 80; for (const r of g.state.requests) if (r.decision==='pending') g.act({kind:'connection',eventId:r.eventId,accept:true}); lv.runner.stepOnce(); }
  for (const [type,node] of [['solar','brightwater'],['battery','littlehaven'],['gas','dovecote']]) g.act({ kind: 'build', type, node });
  for (let i = 0; i < 400; i++) { g.state.cash = 200; g.state.approval = 80; lv.runner.stepOnce(); }
  while (g.state.tick % 24 !== 19) lv.runner.stepOnce();
  lv.bubble = null;
});
await p.waitForTimeout(600);
await p.screenshot({ path: `shots/${name}.png` });
await b.close();
