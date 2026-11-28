// Elapsed-year units throughout (endYear = tick/576).
// gasOnly / any player: end time vs gas crisis timing. Usage: gasan.ts [player]
import { readFileSync } from 'node:fs';
import { World } from '../src/sim/world';
const pl = process.argv[2] ?? 'gasOnly';
const rs = JSON.parse(readFileSync('balance/results-standard.json', 'utf8')).filter((r: any) => r.player === pl);
for (const r of rs) {
  const w = new World(r.seed, 'standard');
  w.ensure(16 * 576);
  const cr = w.events.filter((e) => e.kind === 'gasshortage' && (e.mult ?? 1) >= 2).map((e) => `${(e.start / 576).toFixed(2)}-${(e.end / 576).toFixed(2)}x${e.mult!.toFixed(1)}`);
  console.log(`${r.seed} ${r.outcome.padEnd(8)} end ${r.endYear.toFixed(2)} inCrisis ${r.endedInGasCrisis ? 'Y' : '-'} BO1 ${r.firstBlackoutYear} big ${r.firstBigBlackoutYear} uns ${r.unservedMWh.toFixed(0)} minCash ${r.minCash.toFixed(1)} | crises ${cr.join(' ')}`);
}
