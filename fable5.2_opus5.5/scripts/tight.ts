// Share of winning runs whose tightest winter hour was within 10% of available, by year and player.
import { readFileSync } from 'node:fs';
const rs = JSON.parse(readFileSync('balance/results-standard.json', 'utf8')).filter((r: any) => r.outcome === 'charter' && ['sensible', 'nuclearLed', 'hydroLed', 'thermalRenewable'].includes(r.player));
const by: Record<string, number[][]> = {};
for (const r of rs) { const a = (by[r.player] ??= Array.from({ length: 17 }, () => [0, 0])); for (const [y, m] of Object.entries(r.winterTight)) { a[+y][1]++; if ((m as number) <= 0.1) a[+y][0]++; } }
for (const [p, a] of Object.entries(by)) console.log(p.padEnd(16), a.slice(1).map(([c, n]) => n ? (100 * c / n).toFixed(0).padStart(4) : '   -').join(''));
