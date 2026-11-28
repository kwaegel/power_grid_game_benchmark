// CLI runner: simulate a full 16-year charter.
// Usage: node bin/simulate.mjs [seed] [strategy] [ticks]
import { Game } from '../src/sim/game.js';

const seed = parseInt(process.argv[2] || '1', 10);
const strategy = process.argv[3] || 'sensibleMixed';
const maxTicks = parseInt(process.argv[4] || '0', 10);

const game = new Game({ seed, mode: 'standard' });

const start = Date.now();
const ticks = maxTicks || (16 * 576);
for (let i = 0; i < ticks; i++) {
  game.act(strategy);
  game.tickOne();
  if (game.result) break;
}
const elapsed = Date.now() - start;
const s = game.getState();
console.log(JSON.stringify({
  seed, strategy, tick: game.tick, year: s.year, result: s.result, lost: s.lost, score: s.score,
  cash: s.cash, approval: Math.round(s.approval), retailPrice: s.retailPrice,
  served: Math.round(s.currentServed), lostMW: Math.round(s.currentLost), demand: Math.round(s.currentDemand),
  plants: s.plants.map(p => `${p.type}x${p.size}MW@${p.nodeId}(${p.status},out=${p.output.toFixed(1)})`),
  elapsedMs: elapsed,
}, null, 2));
