import { Game } from '../src/sim/sim';
import { ALL } from '../src/players/players';
const p = ALL.find(x => x.name === (process.argv[2] ?? 'nothing'))!;
const seed = Number(process.argv[3] ?? 7932);
const g = Game.create(seed, 'standard');
let lastN = 0;
while (!g.state.ended && g.state.tick < 16*576+5) {
  p.tick(g); g.step();
  const s = g.state;
  for (const n of s.notices.slice(lastN === 0 ? 0 : -(s.notices.length - lastN))) {}
  if (s.tick % 144 === 0) {
    const L = s.lastLedger;
    console.log(`Y${Math.floor((s.tick-1)/576)+1}S${Math.floor((s.tick-1)/144)%4} cash ${s.cash.toFixed(1)} lim ${s.creditLimit.toFixed(1)} appr ${s.approval.toFixed(1)} price ${s.price} fair ${s.fair.toFixed(1)} | appr: ${Object.entries(L.approval).map(([k,v])=>k+' '+v.toFixed(1)).join(', ')} | cash: ${Object.entries(L.cash).map(([k,v])=>k+' '+v.toFixed(2)).join(', ')}`);
  }
}
console.log(g.state.ended);
const ev = g.world.events.filter(e=>e.start < g.state.tick).map(e=>`${e.kind}@Y${Math.floor(e.start/576)+1}S${Math.floor(e.start/144)%4}`).join(' ');
console.log(ev);
console.log(g.state.stats.blackouts.slice(0,10).map(b=>`Y${(b.start/576+1).toFixed(2)} ${b.end-b.start}h ${b.mwh.toFixed(0)}MWh ${b.cause}`).join('\n'));
