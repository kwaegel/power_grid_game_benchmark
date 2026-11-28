// Hour-by-hour view of a window for a player/seed. Usage: spell.ts player seed fromYearElapsed hours [step]
import { Game } from '../src/sim/sim';
import { ALL } from '../src/players/players';
import { forecastPeak, dependableAt } from '../src/sim/outlook';
const p = ALL.find(x => x.name === process.argv[2])!;
const g = Game.create(Number(process.argv[3]), 'standard');
const from = Math.round(Number(process.argv[4]) * 576), n = Number(process.argv[5] ?? 96), step = Number(process.argv[6] ?? 3);
while (!g.state.ended && g.state.tick < from + n) {
  const t = g.state.tick; p.tick(g); g.step();
  if (t >= from && (t - from) % step === 0) {
    const r = g.last!;
    console.log(`${(t/576).toFixed(3)} h${t%24} T${g.world.temp[t].toFixed(0)} dem ${r.totalDemand.toFixed(0)} srv ${r.totalServed.toFixed(0)} avail ${r.available.toFixed(0)} imp ${r.imports.toFixed(0)} int ${r.interrupted.toFixed(0)} | ${g.state.units.filter(u=>u.status!=='retired').map(u=>`${u.type[0]}${u.type==='pumped'?'p':''}${u.status!=='online'?'('+u.status.slice(0,3)+')':''}${u.tripUntil>t?'T':''}${u.maintUntil>t?'M':''}:${u.output.toFixed(0)}${u.energy?'/'+(u.stored/u.energy*100).toFixed(0)+'%':''}`).join(' ')} | ${g.world.eventsAt(t).map(e=>e.kind).join(',')}`);
  }
}
const s = g.state; console.log('fcPeak', forecastPeak(s, g.world, Math.floor(s.tick/144)).toFixed(0), 'dep', dependableAt(s, s.tick).toFixed(0), 'cash', s.cash.toFixed(1), 'appr', s.approval.toFixed(0));
