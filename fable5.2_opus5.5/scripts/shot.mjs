// Usage: node scripts/shot.mjs <name> [js-to-run-before-shot...]
import { chromium } from 'playwright';
const [, , name, ...steps] = process.argv;
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text()); });
await page.goto(process.env.URL ?? 'http://localhost:4173/');
await page.waitForTimeout(500);
for (const s of steps) {
  if (s.startsWith('wait:')) { await page.waitForTimeout(Number(s.slice(5))); continue; }
  if (s.startsWith('click:')) { await page.click(s.slice(6)); continue; }
  if (s.startsWith('shot:')) { await page.screenshot({ path: `shots/${s.slice(5)}.png` }); continue; }
  const r = await page.evaluate(s);
  if (r !== undefined) console.log('=>', JSON.stringify(r)?.slice(0, 500));
}
await page.screenshot({ path: `shots/${name}.png` });
console.log(errs.length ? errs.join('\n') : 'no console errors');
await browser.close();
