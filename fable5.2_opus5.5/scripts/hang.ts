import { Game } from '../src/sim/sim';
import { buildEverything } from '../src/players/players';
import { FlowGraph } from '../src/sim/flow';
(globalThis as any).__flowDebug = true;
const g = Game.create(23770, 'standard');
while (g.state.tick < 167) { buildEverything.tick(g); g.step(); }
buildEverything.tick(g);
const orig = FlowGraph.prototype.solve;
FlowGraph.prototype.solve = function (s, t, maxIter) {
  let iters = 0; const self = this;
  const r = orig.call(this, s, t, 10000);
  console.log('n', this.n, 'arcs', this.to.length, 'flow', r);
  return r;
};
console.log(g.state.units.map(u => `${u.id}:${u.type}:${u.status}:${u.output.toFixed(1)}:${u.stored.toFixed(0)}`).join(' '));
g.step();
console.log('done');
