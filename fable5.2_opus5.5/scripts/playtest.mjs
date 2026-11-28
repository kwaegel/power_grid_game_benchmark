// Browser play-test: drives the real UI through Chromium, takes screenshots at key moments and
// checks save/reload/export/import. Usage: node scripts/playtest.mjs [url] (server must be running)
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';

const URL = process.argv[2] ?? 'http://localhost:4173/';
const OUT = process.env.OUT ?? 'shots';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') problems.push('console.error: ' + m.text()); });
const shot = async (n) => { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${n}.png` }); console.log('shot', n); };
const ev = (f, a) => page.evaluate(f, a);
const state = () => ev(() => { const s = window.lv.game.state; return { tick: s.tick, cash: +s.cash.toFixed(2), appr: +s.approval.toFixed(1), ended: s.ended?.reason ?? null, tut: s.tutorial, score: Math.round(s.score) }; });
/** Run the clock (as fast as possible) until cond(state) is true or maxTicks pass. */
const runUntil = (cond, maxTicks) => ev(([c, m]) => {
  const f = new Function('s', 'g', 'return (' + c + ')');
  const r = window.lv.runner;
  for (let i = 0; i < m; i++) {
    if (f(r.game.state, r.game)) return { ok: true, tick: r.game.state.tick };
    if (!r.stepOnce()) return { ok: false, ended: true, tick: r.game.state.tick };
  }
  return { ok: false, tick: r.game.state.tick };
}, [cond, maxTicks]);

await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForTimeout(500);
await shot('01-start-screen');
await page.fill('#seedIn', '4242');
await page.click('#goBtn');
await shot('02-tutorial-1');
await page.click('[data-act*=tutNext]');
// Tutorial step 2: build something by clicking the map
const box = await page.locator('#map').boundingBox();
const sunny = await ev(() => { const m = window.lv.map; const n = { x: 24, y: 53 }; return [m.sx(n.x), m.sy(n.y)]; });
await page.mouse.click(box.x + sunny[0], box.y + sunny[1]);
await shot('03-place-panel');
await page.click('.buildopt[data-act*="\\"gas\\""]');
// step 3: price
await page.click('[data-act*="\\"d\\":1"]');
// step 4: outlook tab
await page.click('[data-tab=outlook]');
await shot('04-outlook');
// step 5: run the clock at 1x for a bit in real time, then fast until the first warning
await page.click('.speed button:nth-child(2)');
await page.waitForTimeout(3000);
console.log('after 3s at 1x', await state());
console.log('first warning', await runUntil("s.notices.some(n => n.kind === 'warn' && n.major)", 3000));
await shot('05-first-warning');
await page.click('[data-act*=tutNext]').catch(() => {});
console.log('tutorial', (await state()).tut);

// A light-touch player: some builds and price rises across the years
const plan = [
  [700, { kind: 'build', type: 'solar', node: 'sunnyflats' }],
  [1200, { kind: 'build', type: 'wind', node: 'windyridge' }],
  [1500, { kind: 'setPrice', price: 66 }],
  [2000, { kind: 'build', type: 'coal', node: 'gullcove' }],
  [2400, { kind: 'newLine', a: 'fernhollow', b: 'gullcove', mw: 150 }],
];
for (const [t, a] of plan) {
  await runUntil(`s.tick >= ${t}`, 5000);
  const r = await ev((x) => window.lv.act(x), a);
  console.log('t', t, a.kind, r);
}
// Mid-game at speed in real time for a few seconds
await page.click('.speed button:nth-child(4)');
await page.waitForTimeout(4000);
await page.click('.speed button:nth-child(1)');
await ev(() => window.lv.select({ kind: 'node', id: 'gullcove' }));
await shot('06-mid-game');
await page.click('[data-tab=money]');
await shot('07-money-tools');
await page.hover('[data-tip=approval]');
await shot('08-approval-breakdown');
await page.hover('[data-tip=cash]');
await shot('09-cash-breakdown');
await page.mouse.move(10, 10);

// An event in progress (forecast event: cold spell / ice storm / heat wave / gale)
const evr = await runUntil("g.world.eventsAt(s.tick).some(e => ['coldspell','icestorm','heatwave','gale'].includes(e.kind) && s.tick - e.start > 20)", 4000);
console.log('event', evr, await ev(() => window.lv.game.world.eventsAt(window.lv.game.state.tick).map((e) => e.kind)));
await page.click('[data-tab=outlook]');
await shot('10-event');

// Save via the UI, reload, continue
await page.click('[data-act*=menu]');
await page.click('#mSave');
await page.fill('#saveName', 'Playtest save');
await page.click('#doSave');
const savedTick = (await state()).tick;
const [download] = await Promise.all([page.waitForEvent('download'), page.click('#doExport')]);
const exportPath = `${OUT}/export.json`;
await download.saveAs(exportPath);
console.log('exported', JSON.parse(readFileSync(exportPath, 'utf8')).state.tick);
await page.reload();
await page.waitForTimeout(500);
await page.click('#contBtn');
const afterReload = await state();
console.log('reload+continue', savedTick, '->', afterReload.tick, afterReload.tick === savedTick ? 'OK' : 'MISMATCH');
// Clear storage, import the exported file
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForTimeout(500);
const hasCont = await page.$('#contBtn');
console.log('after clear, continue button present:', !!hasCont);
await page.click('#loadBtn');
await page.setInputFiles('#importFile', exportPath);
await page.waitForTimeout(300);
const afterImport = await state();
console.log('import', afterImport.tick, afterImport.tick === savedTick ? 'OK' : 'MISMATCH');

// A blackout, with its cause explained
const bo = await runUntil('s.consumers.some(c => c.active && c.demand > 0 && c.served / c.demand < 0.75 && s.tick % 24 >= 17)', 8000);
console.log('blackout', bo);
const dark = await ev(() => { const s = window.lv.game.state; const c = [...s.consumers].filter((c) => c.active && c.demand > 0).sort((a, b) => a.served / a.demand - b.served / b.demand)[0]; return c ? { id: c.id, cause: c.cause } : null; });
console.log('dark town', dark);
if (dark) await ev((id) => window.lv.select({ kind: 'node', id }), dark.id);
await shot('11-blackout');

// Lose: stop investing, slash nothing, run until the end
const end = await runUntil('s.ended', 16 * 576);
console.log('end', end, await state());
await page.waitForTimeout(800);
await shot('12-end-screen');
await page.click('#eLook').catch(() => {});
await shot('13-after-end');

console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no console errors or page errors');
await browser.close();
