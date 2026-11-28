import type { RunResult } from './balance';

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)}%` : 'n/a');

export function summarize(results: RunResult[]) {
  const by = new Map<string, RunResult[]>();
  for (const r of results) (by.get(r.player) ?? by.set(r.player, []).get(r.player)!).push(r);
  console.log('\nplayer            n   win%  fired  bankr  meanEndY  firstBO(y)  meanUnservedMWh  meanScore  built');
  for (const [p, rs] of by) {
    const n = rs.length;
    const win = rs.filter((r) => r.outcome === 'charter').length;
    const fired = rs.filter((r) => r.outcome === 'fired').length;
    const bank = rs.filter((r) => r.outcome === 'bankrupt').length;
    const endY = rs.reduce((a, r) => a + r.endYear, 0) / n;
    const fb = rs.filter((r) => r.firstBlackoutYear !== null);
    const fbY = fb.reduce((a, r) => a + r.firstBlackoutYear!, 0) / Math.max(1, fb.length);
    const uns = rs.reduce((a, r) => a + r.unservedMWh, 0) / n;
    const sc = rs.reduce((a, r) => a + r.score, 0) / n;
    const built: Record<string, number> = {};
    for (const r of rs) for (const [k, v] of Object.entries(r.built)) built[k] = (built[k] ?? 0) + v / n;
    console.log(`${p.padEnd(16)} ${String(n).padStart(3)}  ${pct(win, n).padStart(5)}  ${pct(fired, n).padStart(5)}  ${pct(bank, n).padStart(5)}  ${endY.toFixed(1).padStart(8)}  ${fbY.toFixed(1).padStart(9)}  ${uns.toFixed(0).padStart(15)}  ${sc.toFixed(0).padStart(9)}  ${Object.entries(built).map(([k, v]) => `${k}:${v.toFixed(1)}`).join(' ')}`);
  }
  const t = targets(results);
  console.log('\nTargets:');
  for (const row of t) console.log(`${row.pass ? 'PASS' : 'MISS'}  ${row.target}: ${row.measured} (n=${row.n})`);
  return t;
}

export interface TargetRow { target: string; measured: string; n: number; pass: boolean }

export function targets(results: RunResult[]): TargetRow[] {
  const of = (p: string) => results.filter((r) => r.player === p);
  const rows: TargetRow[] = [];
  {
    const rs = of('nothing');
    if (rs.length) {
      const fb34 = rs.filter((r) => r.firstBlackoutYear !== null && r.firstBlackoutYear >= 3 && r.firstBlackoutYear <= 4).length;
      const fbEarly = rs.filter((r) => r.firstBlackoutYear !== null && r.firstBlackoutYear < 3).length;
      const over7 = rs.filter((r) => r.outcome !== 'charter' && r.endYear <= 7).length;
      rows.push({ target: '1a Does nothing: first blackout in years 3-4', measured: `${pct(fb34, rs.length)} in y3-4, ${pct(fbEarly, rs.length)} earlier`, n: rs.length, pass: fb34 / rs.length >= 0.6 });
      rows.push({ target: '1b Does nothing: run over by year 7', measured: pct(over7, rs.length), n: rs.length, pass: over7 / rs.length >= 0.9 });
    }
  }
  {
    const rs = of('gasOnly');
    if (rs.length) {
      const fail = rs.filter((r) => r.outcome !== 'charter').length;
      const inCrisis = rs.filter((r) => r.endedInGasCrisis).length;
      const early = rs.filter((r) => r.outcome !== 'charter' && r.endYear < 7).length;
      rows.push({ target: '2 Gas only: fails during a gas crisis in most seeds (does well early)', measured: `${pct(fail, rs.length)} fail, ${pct(inCrisis, rs.length)} during/just after a gas crisis, ${pct(early, rs.length)} fail before y7`, n: rs.length, pass: inCrisis / rs.length > 0.5 && early / rs.length < 0.25 });
    }
  }
  {
    const rs = of('renewables');
    if (rs.length) {
      const withLong = rs.filter((r) => r.hadLongCold);
      const severe = withLong.filter((r) => (r.firstLongColdUnserved ?? 0) >= 300).length;
      const sumUns = rs.reduce((a, r) => a + r.summerUnserved, 0) / rs.length;
      rows.push({ target: '3 Wind/solar/batteries: severe blackout (>=300 MWh) in first long still cold spell; comfortable summer', measured: `${pct(severe, withLong.length)} severe; mean summer unserved ${sumUns.toFixed(0)} MWh/run`, n: withLong.length, pass: severe / Math.max(1, withLong.length) >= 0.8 });
    }
  }
  {
    const rs = of('buildEverything');
    if (rs.length) {
      const b8 = rs.filter((r) => r.outcome === 'bankrupt' && r.endYear < 8).length;
      rows.push({ target: '4 Builds everything: runs out of credit (bankrupt) before year 8', measured: pct(b8, rs.length), n: rs.length, pass: b8 / rs.length >= 0.8 });
    }
  }
  {
    const rs = of('neverRaise');
    if (rs.length) {
      const coal = rs.filter((r) => (r.built.coal ?? 0) > 0).length;
      const win = rs.filter((r) => r.outcome === 'charter').length;
      const bank = rs.filter((r) => r.outcome === 'bankrupt').length;
      rows.push({ target: '5 Never raises price: cannot fund coal replacement', measured: `${pct(win, rs.length)} finish; ${pct(bank, rs.length)} go bankrupt; ${pct(coal, rs.length)} even start a coal plant`, n: rs.length, pass: win / rs.length <= 0.2 });
    }
  }
  {
    const rs = of('sensible');
    if (rs.length) {
      const win = rs.filter((r) => r.outcome === 'charter');
      const withBO = win.filter((r) => r.blackouts > 0).length;
      rows.push({ target: '6 Sensible mixed plan: ~70% finish, usually with >=1 blackout', measured: `${pct(win.length, rs.length)} finish; ${pct(withBO, win.length)} of finishers had a blackout`, n: rs.length, pass: win.length / rs.length >= 0.6 && win.length / rs.length <= 0.8 && withBO / Math.max(1, win.length) >= 0.5 });
    }
  }
  {
    const names = ['nuclearLed', 'hydroLed', 'thermalRenewable', 'sensible'];
    const parts: string[] = [];
    let allCan = true;
    const winners = results.filter((r) => names.includes(r.player) && r.outcome === 'charter');
    for (const p of names.slice(0, 3)) {
      const rs = of(p);
      if (!rs.length) continue;
      const w = rs.filter((r) => r.outcome === 'charter').length;
      parts.push(`${p} ${pct(w, rs.length)}`);
      if (w / rs.length < 0.25) allCan = false;
    }
    const types = ['coal', 'gas', 'nuclear', 'hydro', 'wind', 'solar', 'battery', 'pumped'];
    const inAll = types.filter((t) => winners.length && winners.every((r) => (r.built[t] ?? 0) > 0));
    rows.push({ target: '7 Several ways to win; no plant type in every winning run', measured: `${parts.join(', ')}; types built in every win: ${inAll.join(',') || 'none'}`, n: winners.length, pass: allCan && inAll.length === 0 });
  }
  {
    const win = results.filter((r) => ['sensible', 'nuclearLed', 'hydroLed', 'thermalRenewable'].includes(r.player) && r.outcome === 'charter');
    let close = 0, total = 0;
    for (const r of win) for (const [, m] of Object.entries(r.winterTight)) { total++; if (m <= 0.1) close++; }
    rows.push({ target: '8 Close calls: tightest winter hour within ~10% of available capacity in most winters (winning runs)', measured: `${pct(close, total)} of ${total} winters`, n: win.length, pass: close / Math.max(1, total) > 0.5 });
  }
  return rows;
}
