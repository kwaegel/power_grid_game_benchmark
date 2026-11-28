import { Game } from '../src/sim/sim';
import { sensible } from '../src/players/players';
const g = Game.create(7932, 'standard');
while (!g.state.ended) { sensible.tick(g); g.step(); }
console.log('ended', g.state.ended?.reason, 'tick', g.state.tick, 'score', Math.round(g.state.score));
console.log(g.act({ kind: 'continueOvertime' }));
let n = 0;
while (!(g.state.ended && !g.state.overtime) && n < 576 * 6) { sensible.tick(g); g.step(); n++; }
console.log('after overtime', g.state.tick / 576, g.state.ended, g.state.overtime, Math.round(g.state.score));
console.log('save size KB', (JSON.stringify(g.state).length / 1024).toFixed(0));
