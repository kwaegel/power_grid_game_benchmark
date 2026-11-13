// End-to-end play-test in a real (headless) Chromium via playwright-core.
// Starts the game server, plays through the UI, and checks saving, export/import, disasters and game over.
// Usage: npm run e2e            (set CHROMIUM_PATH if Chromium is not at /usr/bin/chromium)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 8000 + Math.floor(Math.random() * 900);
const GAME_URL = `http://127.0.0.1:${PORT}/`;
const OUT = new URL('../test-output/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };

const server = spawn(process.execPath, ['server.js'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT: String(PORT) }, stdio: 'pipe' });
await new Promise((res) => server.stdout.once('data', res));
const profile = mkdtempSync(join(tmpdir(), 'kv-e2e-'));
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'], viewport: { width: 1366, height: 800 }, acceptDownloads: true,
});
const p = ctx.pages()[0] || await ctx.newPage();
const errors = [];
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
p.on('pageerror', (e) => errors.push(e.message));

const st = () => p.evaluate(() => { const s = window.__kv.s; return s && { hour: s.hour, money: s.money, plants: JSON.stringify(s.plants), over: s.gameOver && s.gameOver.reason, disasters: s.stats.disasters, pending: !!s.pendingDecision }; });
const modalOpen = () => p.evaluate(() => !document.getElementById('modalLayer').classList.contains('hidden'));
const tilePos = (x, y) => p.evaluate(([x, y]) => { const c = window.__kv.renderer.tileCenter(x, y); const b = document.getElementById('map').getBoundingClientRect(); return { x: b.left + c.x, y: b.top + c.y }; }, [x, y]);
const spot = (type) => p.evaluate(async (type) => {
  const sim = await import('/src/sim.js'); const s = window.__kv.s;
  for (let y = 0; y < 10; y++) for (let x = 0; x < 16; x++) if (sim.canBuild(s, type, x, y).ok && sim.tileAt(s, x, y).t !== 'forest') return { x, y };
  return null;
}, type);
async function runFor(ms, pick = 0) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await p.waitForTimeout(200);
    if (await modalOpen()) {
      const choices = await p.$$('.choice:not([disabled])');
      if (!choices.length) return 'modal';
      await choices[Math.min(pick, choices.length - 1)].click();
    }
    if ((await st())?.over) return 'over';
  }
  return 'time';
}

try {
  console.log('Title & new game');
  await p.goto(GAME_URL); await p.waitForTimeout(500);
  check(await p.isVisible('#tNew'), 'title screen shows New game');
  await p.click('#tNew'); await p.waitForTimeout(300);
  check(await p.isVisible('#coach'), 'coach welcome tip appears');
  await p.click('#coachNext');

  console.log('Building through the map');
  const g = await spot('gas');
  await p.keyboard.press('2');
  const gp = await tilePos(g.x, g.y); await p.mouse.move(gp.x, gp.y); await p.mouse.click(gp.x, gp.y);
  const s1 = await st();
  check(JSON.parse(s1.plants).some((q) => q.type === 'gas' && q.status === 'building'), 'clicking a tile starts building a gas plant');
  await p.screenshot({ path: join(OUT, 'e2e-1-built.png') });

  console.log('Time passes and disasters get answered');
  await p.click('[data-speed="4"]');
  await runFor(25000);
  const s2 = await st();
  check(s2.hour > s1.hour + 300, `time advanced (${s1.hour} → ${s2.hour} hours)`);
  check(s2.disasters >= 1, `lived through at least one disaster (${s2.disasters})`);

  console.log('Inspector actions');
  await p.click('#btnPause');
  const coal = await p.evaluate(() => { const q = window.__kv.s.plants[0]; return { x: q.x, y: q.y }; });
  const cp = await tilePos(coal.x, coal.y); await p.mouse.click(cp.x, cp.y); await p.waitForTimeout(200);
  check(await p.isVisible('#inspector'), 'clicking a plant opens the inspector');
  await p.screenshot({ path: join(OUT, 'e2e-2-inspector.png') });
  await p.dispatchEvent('[data-act="toggle"]', 'pointerdown');
  check(await p.evaluate(() => window.__kv.s.plants[0].status === 'off'), 'plant can be switched off');
  await p.dispatchEvent('[data-act="toggle"]', 'pointerdown');
  check(await p.evaluate(() => window.__kv.s.plants[0].status === 'on'), 'and back on');

  console.log('Save → reload → continue');
  await p.click('#btnMenu'); await p.click('#mSave');
  const before = await st();
  await p.reload(); await p.waitForTimeout(500);
  check(await p.isVisible('#tContinue'), 'title offers Continue after reload');
  await p.click('#tContinue'); await p.waitForTimeout(300);
  const after = await st();
  check(after.hour === before.hour && after.plants === before.plants && Math.abs(after.money - before.money) < 1e-6, 'state identical after reload');

  console.log('Export → clear storage → import');
  await p.click('#btnMenu');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#mExport')]);
  const file = join(OUT, 'e2e-export.json'); await dl.saveAs(file);
  check(statSync(file).size > 1000, `exported ${dl.suggestedFilename()}`);
  await p.evaluate(() => { window.__kv.s = null; localStorage.clear(); });
  await p.reload(); await p.waitForTimeout(500);
  check(!(await p.$('#tContinue')), 'no Continue once storage is cleared');
  await p.setInputFiles('#importFile', file); await p.waitForTimeout(400);
  const imp = await st();
  check(imp && imp.hour === before.hour && imp.plants === before.plants, 'imported game matches the export');
  await p.setInputFiles('#importFile', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"nope":1}') });
  await p.waitForTimeout(300);
  check((await p.textContent('#toast')).includes('Import failed'), 'a bad file is rejected with a message');

  console.log('Neglect the grid until the run ends');
  await p.click('[data-speed="4"]');
  const r = await runFor(240000, 99);
  check(r === 'over' || r === 'modal', `run ended (${r})`);
  await p.waitForTimeout(500);
  await p.screenshot({ path: join(OUT, 'e2e-3-gameover.png') });
  check(await p.isVisible('.breakdown .total'), 'game-over screen shows the final score');
  const scores = await p.evaluate(() => JSON.parse(localStorage.getItem('kilowatt-valley.scores.v1') || '[]'));
  check(scores.length >= 1, `score saved to the local best-scores list (${scores[0]?.score})`);
  await p.reload(); await p.waitForTimeout(500);
  check(await p.isVisible('.scores'), 'title screen lists best scores');
  check(!(await p.$('#tContinue')), 'finished run is not offered as Continue');
} catch (e) {
  failures++; console.error(e);
} finally {
  check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close(); server.kill(); rmSync(profile, { recursive: true, force: true });
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}
