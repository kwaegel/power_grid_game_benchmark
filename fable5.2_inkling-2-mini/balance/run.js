// Balance runner: runs scripted policies across seeds and reports the
// design doc's balance targets (lumen-valley-design.md §14).
//
//   node balance/run.js [--seeds 1,2,3] [--policies sensibleMixed,gasOnly] [--mode standard]
//
// Prints a table plus per-target pass/fail. Exit code 0 always.
import { Game } from '../src/sim/game.js';

// Policies from the design doc
const POLICIES = ['doNothing', 'gasOnly', 'windSolarBattery', 'buildEverything', 'neverRaisePrice', 'sensibleMixed', 'nuclearLed', 'hydroStorage', 'mixedThermalRenewable'];

function parseArgs(argv) {
  const out = { seeds: [1, 2, 3, 4, 5, 6, 7, 8], policies: ['doNothing', 'gasOnly', 'windSolarBattery', 'buildEverything', 'neverRaisePrice', 'sensibleMixed', 'nuclearLed', 'hydroStorage', 'mixedThermalRenewable'], mode: 'standard' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seeds') out.seeds = argv[++i].split(',').map(Number);
    else if (a === '--policies') out.policies = argv[++i].split(',');
    else if (a === '--mode') out.mode = argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv);

function runOne(seed, policy, mode) {
  const g = new Game({ seed, mode });
  while (!g.result) {
    g.act(policy);
    g.tickOne();
  }
  const state = g.getState();
  const blackoutTicks = state.blackoutTicks != null ? state.blackoutTicks : state.history.filter(h => h.lost > 1).length;
  // Tightest hour of each winter year (demand / capacity estimate), tracked
  // across the whole run by the game rather than from the capped history.
  const winterTight = Object.values(g.winterUtil || {});
  const tightYears = winterTight.filter(t => t >= 0.90 && t <= 1.10);
  return {
    seed, policy, mode,
    result: state.result, lost: state.lost,
    score: state.score, approval: state.approval, cash: state.cash,
    plants: state.plants.length, lines: state.lines.length,
    blackoutTicks, year: state.year, season: state.season,
    winterMargin: winterTight.length ? Math.min(...winterTight) : null, winterTight: { total: winterTight.length, tight: tightYears.length },
    lostGWh: state.history.reduce((a, h) => a + (h.lost || 0), 0) / 1000,
  };
}

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const rows = [];
for (const seed of args.seeds) {
  for (const policy of args.policies) {
    rows.push(runOne(seed, policy, args.mode));
  }
}

// ---- table ----
console.log(`\nBalancerun — mode=${args.mode} seeds=${args.seeds.join(',')}`);
console.log('');
console.log('Policy          Seed   Result            Score   Blackout  WinterMargin  Year');
console.log('-'.repeat(100));
for (const r of rows) {
  const res = r.result || '?';
  const resStr = r.lost ? `${res}/${r.lost}` : res;
  console.log(`${r.policy.padEnd(18)} ${String(r.seed).padEnd(6)} ${resStr.padEnd(22)} ${String(Math.round(r.score)).padStart(7)}  ${String(r.blackoutTicks).padStart(8)}  ${r.winterMargin == null ? '   n/a ' : (r.winterMargin * 100).toFixed(1).padStart(5) + '%'}  ${r.year}`);
}
console.log('');

// ---- per-policy aggregate ----
console.log('Aggregates:');
console.log('policy        winRate   medianScore  medianBlackoutTicks  bankrupts  fired  wins');
for (const policy of args.policies) {
  const rr = rows.filter(r => r.policy === policy);
  const wins = rr.filter(r => r.result === 'win');
  const losses = rr.filter(r => r.result === 'loss');
  const winRate = wins.length / rr.length;
  const medScore = median(rr.map(r => r.score));
  const medBlackout = median(rr.map(r => r.blackoutTicks));
  const bankrupts = losses.filter(r => r.lost === 'bankrupt').length;
  const fired = losses.filter(r => r.lost === 'fired').length;
  console.log(`${policy.padEnd(16)} ${(winRate * 100).toFixed(0).padStart(6)}%  ${String(Math.round(medScore)).padStart(10)}  ${String(Math.round(medBlackout)).padStart(18)}  ${String(bankrupts).padStart(7)}  ${String(fired).padStart(4)}   ${wins.length}/${rr.length}`);
}
console.log('');

// ---- balance targets (design §14) ----
function targetCheck() {
  const doc = [];
  const doNothing = rows.filter(r => r.policy === 'doNothing');
  const gasOnly = rows.filter(r => r.policy === 'gasOnly');
  const windSolar = rows.filter(r => r.policy === 'windSolarBattery');
  const buildEverything = rows.filter(r => r.policy === 'buildEverything');
  const neverRaise = rows.filter(r => r.policy === 'neverRaisePrice');
  const sensible = rows.filter(r => r.policy === 'sensibleMixed');

  // 1. doNothing: first blackout in years 3-4; run over by year 7
  if (doNothing.length) {
    const years = doNothing.map(r => r.year);
    doc.push({ name: 'doNothing: over by year 7 (nearly every seed)', pass: years.every(y => y <= 7), detail: `years: ${years.join(',')}` });
  }
  // 2. gasOnly: bankrupt or fired in most seeds
  if (gasOnly.length) {
    const fails = gasOnly.filter(r => r.result === 'loss').length;
    doc.push({ name: 'gasOnly: bankrupt/fired in most seeds', pass: fails > gasOnly.length / 2, detail: `${fails}/${gasOnly.length} lost` });
  }
  // 3. windSolarBattery: severe blackout in the first long still, cold spell
  if (windSolar.length) {
    const severe = windSolar.filter(r => r.blackoutTicks > 500).length;
    doc.push({ name: 'windSolarBattery: severe blackout', pass: severe > windSolar.length / 2, detail: `${severe}/${windSolar.length} seeds with >500 blackout ticks` });
  }
  // 4. buildEverything: out of credit before year 8
  if (buildEverything.length) {
    const fails = buildEverything.filter(r => r.result === 'loss' && r.year <= 8).length;
    doc.push({ name: 'buildEverything: loses before year 8', pass: fails > buildEverything.length / 2, detail: `${fails}/${buildEverything.length} lost by yr 8` });
  }
  // 5. neverRaisePrice: cannot fund coal replacements (most seeds lost)
  if (neverRaise.length) {
    const fails = neverRaise.filter(r => r.result === 'loss').length;
    doc.push({ name: 'neverRaisePrice: bankrupt/fired in most seeds', pass: fails > neverRaise.length / 2, detail: `${fails}/${neverRaise.length} lost` });
  }
  // 6. sensibleMixed: ~70% win on Standard, usually with ≥1 blackout
  if (sensible.length) {
    const wins = sensible.filter(r => r.result === 'win');
    const withBlackout = wins.filter(r => r.blackoutTicks > 0).length;
    doc.push({ name: 'sensibleMixed: ~70% win rate on Standard', pass: Math.abs(wins.length / sensible.length - 0.7) <= 0.25, detail: `${wins.length}/${sensible.length} wins (${(wins.length / sensible.length * 100).toFixed(0)}%)` });
    doc.push({ name: 'sensibleMixed: ≥1 blackout in most winning runs', pass: withBlackout >= wins.length * 0.5, detail: `${withBlackout}/${wins.length} winning runs had blackouts` });
  }
  // 7. Several ways to win: nuclear-led, hydro-and-storage-led and mixed
  // thermal-and-renewable plans each finish (at least one seed).
  for (const theme of ['nuclearLed', 'hydroStorage', 'mixedThermalRenewable']) {
    const rows2 = rows.filter(r => r.policy === theme);
    if (!rows2.length) continue;
    const wins = rows2.filter(r => r.result === 'win').length;
    doc.push({ name: `${theme}: can finish`, pass: wins >= 1, detail: `${wins}/${rows2.length} wins` });
  }
  // 8. close calls: tightest hour of most winters within ~10% of available capacity
  if (sensible.length) {
    const wins = sensible.filter(r => r.result === 'win' && r.winterMargin != null);
    const tightRuns = wins.filter(r => r.winterTight && r.winterTight.total && r.winterTight.tight / r.winterTight.total >= 0.5).length;
    const totalTightYears = wins.reduce((a, r) => a + (r.winterTight ? r.winterTight.tight : 0), 0);
    const totalYears = wins.reduce((a, r) => a + (r.winterTight ? r.winterTight.total : 0), 0);
    doc.push({ name: 'sensibleMixed: tightest hour in most winters within ~10% of capacity', pass: tightRuns >= wins.length * 0.5, detail: `${tightRuns}/${wins.length} winning runs (${totalTightYears}/${totalYears} winters at 0.90-1.10)` });
  }
  return doc;
}

const checks = targetCheck();
if (checks.length) {
  console.log('Balance targets (design §14):');
  for (const c of checks) {
    console.log(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.name}  [${c.detail}]`);
  }
}
console.log('');
