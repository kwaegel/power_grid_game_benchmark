// Balance runner: runs scripted players across many seeds without the interface, in parallel.
// Usage: npx tsx scripts/balance.ts [seeds=100] [players=all|comma,list] [mode=standard]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Game } from '../src/sim/sim';
import { ALL } from '../src/players/players';
import { TICKS_PER_YEAR, CHARTER_YEARS } from '../src/sim/params';
import type { Mode } from '../src/sim/params';

export interface RunResult {
  player: string; seed: number; outcome: string; endYear: number; firstBlackoutYear: number | null;
  firstBigBlackoutYear: number | null; unservedMWh: number; blackouts: number; built: Record<string, number>;
  winterTight: Record<number, number>; score: number; minCash: number; worstMWh: number; coldSpellUnserved: number;
  firstLongColdUnserved: number | null; summerUnserved: number; endedInGasCrisis: boolean; hadLongCold: boolean;
  minApproval: number; minApprovalYear: number;
}

function runOne(player: string, seed: number, mode: Mode): RunResult {
  const p = ALL.find((x) => x.name === player)!;
  const g = Game.create(seed, mode);
  let minCash = g.state.cash;
  let summerUns = 0;
  let minAppr = 100, minApprT = 0;
  const maxTick = CHARTER_YEARS * TICKS_PER_YEAR + 5;
  while (!g.state.ended && g.state.tick < maxTick) {
    p.tick(g);
    const before = g.state.stats.unserved;
    g.step();
    if (Math.floor(g.state.tick / 144) % 4 === 1) summerUns += g.state.stats.unserved - before;
    minCash = Math.min(minCash, g.state.cash);
    if (g.state.approval < minAppr) { minAppr = g.state.approval; minApprT = g.state.tick; }
  }
  const s = g.state;
  const blackouts = s.stats.blackouts.filter((b) => b.mwh > 1);
  const big = blackouts.find((b) => b.mwh > 100);
  // first long (>=3 day) still cold spell that happened during the run
  let coldUns = 0;
  let firstLong: number | null = null;
  for (const e of g.world.events) {
    if (e.kind !== 'coldspell' || e.start >= s.tick) continue;
    const k = `${e.id}:unserved`;
    const u = s.eventFlags[k] ?? 0;
    coldUns += u;
    if (firstLong === null && e.end - e.start >= 72) firstLong = u;
  }
  const endT = s.tick;
  const endedInGasCrisis = !!s.ended && s.ended.reason !== 'charter' && g.world.events.some((e) => e.kind === 'gasshortage' && (e.mult ?? 1) >= 2 && endT >= e.start && endT <= e.end + 144);
  return {
    endedInGasCrisis, hadLongCold: firstLong !== null, minApproval: minAppr, minApprovalYear: minApprT / TICKS_PER_YEAR,
    player, seed, outcome: s.ended?.reason ?? 'running', endYear: s.tick / TICKS_PER_YEAR,
    firstBlackoutYear: blackouts.length ? Math.floor(blackouts[0].start / TICKS_PER_YEAR) + 1 : null,
    firstBigBlackoutYear: big ? Math.floor(big.start / TICKS_PER_YEAR) + 1 : null,
    unservedMWh: s.stats.unserved, blackouts: blackouts.length, built: s.stats.builtTypes, winterTight: s.stats.winterTight,
    score: s.score, minCash, worstMWh: s.stats.worst?.mwh ?? 0, coldSpellUnserved: coldUns, firstLongColdUnserved: firstLong, summerUnserved: summerUns,
  };
}

if (isMainThread) {
  const nSeeds = Number(process.argv[2] ?? 100);
  const players = (process.argv[3] && process.argv[3] !== 'all') ? process.argv[3].split(',') : ALL.map((p) => p.name);
  const mode = (process.argv[4] ?? 'standard') as Mode;
  const jobs: [string, number][] = [];
  for (const p of players) for (let s = 1; s <= nSeeds; s++) jobs.push([p, s * 7919 + 13]);
  const nW = Math.min(cpus().length, 12);
  const results: RunResult[] = [];
  let next = 0;
  const t0 = Date.now();
  await new Promise<void>((resolve) => {
    let active = 0;
    for (let i = 0; i < nW; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { mode }, execArgv: ['--import', 'tsx'] });
      active++;
      const feed = () => {
        if (next < jobs.length) w.postMessage(jobs[next++]);
        else { w.terminate(); if (--active === 0) resolve(); }
      };
      w.on('message', (r: RunResult) => { results.push(r); if (r.outcome.startsWith('error')) console.error(r.player, r.seed, r.outcome); if (results.length % 50 === 0) console.error(`${results.length}/${jobs.length}`); feed(); });
      w.on('error', (e) => { console.error(e); });
      feed();
    }
  });
  mkdirSync('balance', { recursive: true });
  writeFileSync(`balance/results-${mode}.json`, JSON.stringify(results));
  console.log(`${results.length} runs in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const { summarize } = await import('./summarize');
  summarize(results);
} else {
  parentPort!.on('message', ([p, s]: [string, number]) => {
    try { parentPort!.postMessage(runOne(p, s, workerData.mode)); }
    catch (e) { parentPort!.postMessage({ player: p, seed: s, outcome: 'error:' + String((e as Error)?.stack ?? e).slice(0, 300), endYear: 0, built: {}, winterTight: {}, blackouts: 0 }); }
  });
}
