// CLI driver for the Lumen Valley simulation.
//
//   node src/sim/cli.js [--seed N] [--mode standard|cosy|stormy] \
//                       [--action sensibleMixed] [--max-ticks N] [--json]
//
// Prints a summary of the run. Fully deterministic for a given seed.
import { Game } from './game.js';

function parseArgs(argv) {
  const out = { seed: 1, mode: 'standard', action: 'sensibleMixed', maxTicks: 0, json: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seed') out.seed = Number(argv[++i]);
    else if (a === '--mode') out.mode = argv[++i];
    else if (a === '--action') out.action = argv[++i];
    else if (a === '--max-ticks') out.maxTicks = Number(argv[++i]);
    else if (a === '--json') out.json = true;
    else if (a === '--help' || a === '-h') { console.log('Usage: node src/sim/cli.js [--seed N] [--mode m] [--action a] [--max-ticks N] [--json]'); process.exit(0); }
  }
  return out;
}

const args = parseArgs(process.argv);
const game = new Game({ seed: args.seed, mode: args.mode });

let ticks = 0;
const maxTicks = args.maxTicks || Infinity;
while (!game.result && ticks < maxTicks) {
  game.act(args.action);
  game.tickOne();
  ticks++;
}

const state = game.getState();

if (args.json) {
  console.log(JSON.stringify({
    seed: args.seed, mode: args.mode, action: args.action,
    ticks, result: state.result, lost: state.lost,
    score: state.score, cash: state.cash, approval: state.approval,
    plants: state.plants.length, lines: state.lines.length,
    year: state.year, season: state.season, date: state.date,
    blackouts: state.blackoutTicks != null ? state.blackoutTicks : state.history.filter(h => h.lost > 1).length,
    eventsLog: state.eventsLog,
  }, null, 2));
} else {
  const result = state.result || 'in progress';
  console.log(`Lumen Valley — seed ${args.seed} (${args.mode})`);
  console.log(`Policy: ${args.action}`);
  console.log(`Result: ${result}${state.lost ? ` (${state.lost})` : ''}`);
  console.log(`End: ${state.date}`);
  console.log(`Score: ${state.score}`);
  console.log(`Cash: $${Math.round(state.cash).toLocaleString('en-US')} · Approval: ${Math.round(state.approval)}`);
  console.log(`Plants: ${state.plants.length} · Lines: ${state.lines.length}`);
  const blackouts = state.blackoutTicks != null ? state.blackoutTicks : state.history.filter(h => h.lost > 1).length;
  console.log(`Blackout ticks: ${blackouts}`);
}
