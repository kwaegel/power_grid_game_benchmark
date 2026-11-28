import { Game } from '../src/sim/sim';
import { neverRaise } from '../src/players/players';
import * as D from '../src/sim/dispatch';
import { writeSync } from 'node:fs';
const g = Game.create(7932, 'standard');
while (g.state.tick < 2237) { neverRaise.tick(g); g.step(); }
neverRaise.tick(g);
writeSync(1, 'calling dispatch\n');
const r = D.dispatch(g.state, g.world, g.state.tick);
writeSync(1, 'dispatch ok ' + r.totalDemand + ' ' + r.totalServed + '\n');
