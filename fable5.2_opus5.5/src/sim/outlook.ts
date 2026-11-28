// Planning numbers shown in the Outlook panel and used by scripted players.
import { MODES, P, PLANTS, TICKS_PER_SEASON, TICKS_PER_YEAR, SEASON_NAMES } from './params';
import { nodeDef } from './map';
import type { GameState, Unit } from './state';
import type { World } from './world';
import { demandOf, meanTempOfSeason, seasonNo, yearOf } from './outlookHelpers';

/** Fraction of nameplate counted as dependable. */
export const DEPENDABLE: Record<string, number> = {
  coal: 1, gas: 1, nuclear: 1, hydro: 0.8, wind: 0.1, solar: 0.05, battery: 0.8, pumped: 1,
};
export const IMPORT_DEPENDABLE = 0.5;

/** Will this unit be available (built, not retired) at tick t? */
export function unitAvailableAt(state: GameState, u: Unit, t: number): boolean {
  if (u.status === 'retired') return false;
  if (u.status === 'mothballed') return false;
  if (u.status === 'building') return state.tick + u.buildLeft <= t;
  if (u.status === 'reactivating' || u.status === 'refurbishing') return u.statusUntil <= t;
  return true;
}

export function dependableAt(state: GameState, t: number, opts: { includeImports?: boolean } = {}): number {
  let cap = 0;
  for (const u of state.units) {
    if (!unitAvailableAt(state, u, t)) continue;
    cap += u.mw * DEPENDABLE[u.type];
  }
  if (opts.includeImports !== false) cap += P.interconnectorMW * IMPORT_DEPENDABLE;
  return cap;
}

/** Expected peak demand of a season (absolute season number), using a cold/hot design day. */
export function forecastPeak(state: GameState, world: World, season: number): number {
  const sIdx = season % 4;
  const o = world.outlook(season);
  const t0 = season * TICKS_PER_SEASON;
  // design temperatures: a cold winter evening, a hot summer afternoon
  const design = meanTempOfSeason(sIdx) + Math.max(-1.5, Math.min(1.5, o.hintedAnom)) + (sIdx === 3 ? -1 : sIdx === 1 ? 8 : -3);
  let best = 0;
  for (const hour of sIdx === 1 ? [15, 18] : [18]) {
    const t = t0 + 3 * 24 + hour;
    let tot = 0;
    for (const c of state.consumers) {
      const pending = state.requests.find((r) => r.node === c.id && r.decision !== 'refuse' && !r.connected && r.connectAt <= t);
      if (!c.active && !pending) continue;
      const cc = c.active ? c : { ...c, scale: 1, growth: MODES[state.mode].growth };
      // project scale forward to that season
      const yearsAhead = (Math.floor(t / TICKS_PER_YEAR) - Math.floor(state.tick / TICKS_PER_YEAR));
      const proj = { ...cc, scale: cc.scale * Math.pow(1 + cc.growth, yearsAhead) };
      tot += demandOf(state, world, proj, t, { temp: design, noNoise: true, noEvents: true });
    }
    best = Math.max(best, tot);
  }
  return best;
}

export interface OutlookRow {
  season: number;
  label: string;
  peak: number;
  dependable: number;
  margin: number; // fraction
  text: string;
}

export function outlookRows(state: GameState, world: World, n = 4): OutlookRow[] {
  const cur = seasonNo(state.tick);
  const rows: OutlookRow[] = [];
  for (let k = 0; k < n; k++) {
    const s = cur + k;
    const t = s * TICKS_PER_SEASON + TICKS_PER_SEASON / 2;
    const peak = forecastPeak(state, world, s);
    const dep = dependableAt(state, t);
    rows.push({
      season: s,
      label: `${SEASON_NAMES[s % 4]} Y${yearOf(s * TICKS_PER_SEASON)}`,
      peak, dependable: dep, margin: (dep - peak) / peak,
      text: world.outlook(s).text,
    });
  }
  return rows;
}

export function unitLabel(u: Unit): string {
  return `${u.name} (${PLANTS[u.type].name}, ${u.mw} MW at ${nodeDef(u.node).name})`;
}
