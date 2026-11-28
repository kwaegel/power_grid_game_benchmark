// First blackout per seed for a player: year, cause, events, unit states. Usage: firstbo3.ts player nSeeds
import { Game } from '../src/sim/sim';
import { ALL } from '../src/players/players';
const p = ALL.find(x => x.name === (process.argv[2] ?? 'nothing'))!;
const n = Number(process.argv[3] ?? 30);
for (let i = 1; i <= n; i++) {
  const seed = i * 7919 + 13;
  const g = Game.create(seed, 'standard');
  while (!g.state.ended) {
    const t = g.state.tick; p.tick(g); g.step(); const r = g.last!;
    if (r.totalDemand - r.totalServed - r.interrupted > 1) {
      const w = g.world;
      console.log(`${seed} Y${(t/576+1).toFixed(2)} S${Math.floor(t/144)%4} h${t%24} T=${w.temp[t].toFixed(1)} dem ${r.totalDemand.toFixed(0)} avail ${r.available.toFixed(0)} imp ${r.imports.toFixed(0)} | ${g.state.units.map(u=>`${u.type}${u.tripUntil>t?'(TRIP)':''}${u.maintUntil>t?'(MAINT)':''}:${u.output.toFixed(0)}${u.type==='hydro'?'/st'+u.stored.toFixed(0):''}`).join(' ')} coal ${g.state.coalStock.toFixed(0)} | ev ${w.eventsAt(t).map(e=>e.kind).join(',')} | ${Object.entries(r.cause).map(([k,v])=>k+':'+v).join(';')}`);
      break;
    }
  }
}
