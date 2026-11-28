import { Game } from '../src/sim/sim';
import { ALL, shortfall } from '../src/players/players';
import { outlookRows } from '../src/sim/outlook';
const p = ALL.find(x => x.name === (process.argv[2] ?? 'sensible'))!;
const g = Game.create(Number(process.argv[3] ?? 7932), 'standard');
const orig = g.act.bind(g);
g.act = (a) => { const r = orig(a); if (a.kind === 'build' && r.ok) { console.log(`Y${(g.state.tick/576+1).toFixed(2)} BUILD ${a.type} @${a.node} cash ${g.state.cash.toFixed(1)} short ${shortfall(g,0.15,7,10).toFixed(0)}`); } return r; };
while (!g.state.ended && g.state.tick < 9216) { p.tick(g); g.step(); if (g.state.tick % 1152 === 0) console.log(outlookRows(g.state, g.world, 4).map(r=>`${r.label} pk ${r.peak.toFixed(0)} dep ${r.dependable.toFixed(0)}`).join(' | ')); }
console.log(g.state.units.map(u=>`${u.type}:${u.status}`).join(' '));
