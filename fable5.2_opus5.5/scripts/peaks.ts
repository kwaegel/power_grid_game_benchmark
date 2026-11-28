import { Game } from '../src/sim/sim';
import { sensible } from '../src/players/players';
const g = Game.create(7932, 'standard');
while (!g.state.ended && g.state.tick < 9216) { sensible.tick(g); g.step(); }
console.log(Object.entries(g.state.stats.yearDemandPeak).map(([y,v])=>`Y${y}:${v.toFixed(0)}`).join(' '));
console.log(g.state.consumers.map(c=>`${c.id} ${c.active} scale ${c.scale.toFixed(2)}`).join(' | '));
