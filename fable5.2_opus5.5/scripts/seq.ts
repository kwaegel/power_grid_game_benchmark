import { Game } from '../src/sim/sim';
import { ALL } from '../src/players/players';
for (const p of ALL.filter(x => !process.argv[2] || x.name === process.argv[2])) for (let s = 1; s <= 3; s++) {
  const seed = s * 7919 + 13;
  const g = Game.create(seed, 'standard'); const t0 = performance.now();
  while (!g.state.ended && g.state.tick < 16*576+5) { p.tick(g); g.step(); if (performance.now()-t0 > 20000) { console.log('SLOW', p.name, seed, g.state.tick); break; } }
  console.log(p.name, seed, g.state.ended?.reason, (performance.now()-t0).toFixed(0));
}
