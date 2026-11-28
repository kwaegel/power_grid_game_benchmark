import { Game } from '../src/sim/sim';
import { neverRaise as buildEverything } from '../src/players/players';
import { writeSync } from 'node:fs';
const g = Game.create(7932, 'standard');
while (!g.state.ended) { writeSync(1, `p${g.state.tick}\n`); buildEverything.tick(g); writeSync(1, `s\n`); g.step(); }
writeSync(1, 'END ' + g.state.ended.reason + '\n');
