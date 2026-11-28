import { Game } from '../src/sim/sim';
import { ALL } from '../src/players/players';
const p = ALL.find(x => x.name === process.argv[2])!;
for (let i = 1; i <= 4; i++) {
  const seed = i * 7919 + 13;
  const g = Game.create(seed, 'standard');
  const orig = g.act.bind(g); const acts: string[] = [];
  g.act = (a) => { const r = orig(a); if (r.ok && a.kind !== 'setPrice') acts.push(`${(g.state.tick/576+1).toFixed(2)}:${a.kind}${'type' in a ? ':' + a.type : ''}`); return r; };
  while (!g.state.ended) {
    const t = g.state.tick; p.tick(g); g.step(); const r = g.last!;
    if (r.totalDemand - r.totalServed - r.interrupted > 0.5) {
      const w = g.world;
      console.log(`seed ${seed} Y${(t/576+1).toFixed(2)} h${t%24} dem ${r.totalDemand.toFixed(0)} avail ${r.available.toFixed(0)} | ${g.state.units.map(u=>`${u.type}/${u.status}${u.tripUntil>t?'(TRIP)':''}${u.maintUntil>t?'(MAINT)':''}:${u.output.toFixed(0)}`).join(' ')} | ${Object.values(r.cause)[0]}`);
      console.log('  acts', acts.slice(0, 12).join(' '));
      break;
    }
  }
}
