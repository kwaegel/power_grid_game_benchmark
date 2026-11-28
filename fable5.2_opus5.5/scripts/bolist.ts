// List blackouts (>1 MWh) for a player over seeds. Usage: bolist.ts player nSeeds [season filter 0-3]
import { Game } from '../src/sim/sim';
import { ALL } from '../src/players/players';
const p = ALL.find(x => x.name === (process.argv[2] ?? 'renewables'))!;
const n = Number(process.argv[3] ?? 10);
const sf = process.argv[4] !== undefined ? Number(process.argv[4]) : -1;
for (let i = 1; i <= n; i++) {
  const seed = i * 7919 + 13;
  const g = Game.create(seed, 'standard');
  while (!g.state.ended && g.state.tick < 16 * 576 + 5) { p.tick(g); g.step(); }
  const bs = g.state.stats.blackouts.filter(b => b.mwh > 1 && (sf < 0 || Math.floor(b.start / 144) % 4 === sf));
  console.log(`${seed} ${g.state.ended?.reason} @${(g.state.tick/576).toFixed(2)}: ` + bs.map(b => `[${(b.start/576).toFixed(2)} S${Math.floor(b.start/144)%4} ${b.end-b.start}h ${b.mwh.toFixed(0)} ${b.cause.slice(0,30)} ev:${g.world.eventsAt(b.start).map(e=>e.kind).join(',')}]`).join(' '));
}
