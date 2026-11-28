import { Game } from '../src/sim/sim';
import { ALL } from '../src/players/players';
const name = process.argv[2] ?? 'sensible';
const p = ALL.find(x => x.name === name)!;
const g = Game.create(8, 'standard');
const t0 = performance.now(); let tp = 0, ts = 0;
while (!g.state.ended && g.state.tick < 16*576+5) {
  const a = performance.now(); p.tick(g); const b = performance.now(); g.step(); const c = performance.now();
  tp += b - a; ts += c - b;
  if (g.state.tick % 576 === 0) console.log('y', g.state.tick/576, 'player ms', tp.toFixed(0), 'step ms', ts.toFixed(0), 'units', g.state.units.length, 'events', g.world.events.length);
}
console.log(name, g.state.ended?.reason, (performance.now()-t0).toFixed(0));
