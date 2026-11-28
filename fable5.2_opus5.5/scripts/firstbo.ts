import { Game } from '../src/sim/sim';
import { dispatch } from '../src/sim/dispatch';
for (let i = 1; i <= 12; i++) {
  const seed = i * 7919 + 13;
  const g = Game.create(seed, 'standard');
  while (!g.state.ended) {
    const t = g.state.tick; g.step(); const r = g.last!;
    if (r.totalDemand - r.totalServed - r.interrupted > 0.5) {
      const w = g.world;
      console.log(`seed ${seed} Y${(t/576+1).toFixed(2)} S${Math.floor(t/144)%4} h${t%24} T=${w.temp[t].toFixed(1)} dem ${r.totalDemand.toFixed(0)} avail ${r.available.toFixed(0)} imp ${r.imports.toFixed(0)} | ${g.state.units.map(u=>`${u.type}${u.tripUntil>t?'(TRIP)':''}${u.maintUntil>t?'(MAINT)':''}:${u.output.toFixed(0)}${u.type==='hydro'?'/st'+u.stored.toFixed(0):''}`).join(' ')} | ev ${w.eventsAt(t).map(e=>e.kind).join(',')} | ${Object.values(r.cause)[0]}`);
      break;
    }
  }
}
