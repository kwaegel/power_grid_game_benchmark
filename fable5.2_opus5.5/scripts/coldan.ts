// First long (>=72h) cold spell per seed: when, severity, and a player's unserved in it. Usage: coldan.ts [player]
import { readFileSync } from 'node:fs';
import { World } from '../src/sim/world';
const pl = process.argv[2] ?? 'renewables';
const rs = JSON.parse(readFileSync('balance/results-standard.json', 'utf8')).filter((r: any) => r.player === pl);
for (const r of rs) {
  const w = new World(r.seed, 'standard'); w.ensure(8 * 576);
  const cs = w.events.filter((e) => e.kind === 'coldspell').map((e) => `${(e.start / 576).toFixed(2)}:${((e.end - e.start) / 24).toFixed(1)}d:sv${e.severity.toFixed(2)}`);
  console.log(r.seed, r.outcome, r.endYear.toFixed(2), 'firstLong', r.firstLongColdUnserved?.toFixed(0), '|', cs.slice(0, 6).join(' '));
}
