import { Game } from '../src/sim/sim';
import { TICKS_PER_YEAR } from '../src/sim/params';
for (const seed of [1, 2, 3]) {
  const t0 = performance.now();
  const g = Game.create(seed, 'standard');
  while (!g.state.ended) {
    g.step();
    if (g.state.tick % TICKS_PER_YEAR === 0) {
      const s = g.state;
      console.log(`seed ${seed} y${s.tick / TICKS_PER_YEAR} cash ${s.cash.toFixed(1)} appr ${s.approval.toFixed(1)} peak ${s.stats.yearDemandPeak[s.tick / TICKS_PER_YEAR]?.toFixed(0)} uns ${(s.stats.yearUnserved[s.tick / TICKS_PER_YEAR] ?? 0).toFixed(0)} fair ${s.fair.toFixed(1)}`);
    }
  }
  console.log(seed, g.state.ended, 'ticks', g.state.tick, 'ms', (performance.now() - t0).toFixed(0), 'first blackout year', (g.state.stats.firstBlackoutTick / TICKS_PER_YEAR + 1).toFixed(2));
}
