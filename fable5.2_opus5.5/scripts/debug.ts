import { Game } from '../src/sim/sim';
const seed = Number(process.argv[2] ?? 2);
const g = Game.create(seed, 'standard');
let shown = 0;
while (!g.state.ended && shown < 6) {
  const t = g.state.tick;
  g.step();
  const r = g.last!;
  if (r.totalDemand - r.totalServed > 0.5) {
    shown++;
    const w = g.world;
    console.log(`t=${t} h=${t%24} temp=${w.temp[t].toFixed(1)} wind=${w.wind[t].toFixed(1)} dem=${r.totalDemand.toFixed(0)} served=${r.totalServed.toFixed(0)} avail=${r.available.toFixed(0)} imp=${r.imports.toFixed(0)} spill=${r.spill.toFixed(0)}`);
    console.log('  causes', JSON.stringify(r.cause));
    console.log('  demand', JSON.stringify(Object.fromEntries(Object.entries(r.demand).map(([k,v])=>[k,+v.toFixed(0)]))), 'served', JSON.stringify(Object.fromEntries(Object.entries(r.served).map(([k,v])=>[k,+v.toFixed(0)]))));
    console.log('  units', g.state.units.map(u=>`${u.type}:${u.output.toFixed(0)} st=${u.stored.toFixed(0)} trip=${u.tripUntil>t} maint=${u.maintUntil>t}`).join(' | '));
    console.log('  lines', g.state.lines.map(l=>`${l.id}:${l.flow.toFixed(0)}/${l.mw}${l.damaged?'X':''}`).join(' '));
    console.log('  events', w.eventsAt(t).map(e=>e.kind).join(','));
  }
}
