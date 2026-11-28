// Forecast series for the supply & demand strip and the outlook panel. Uses only the forecast
// (truth + lead-dependent error), never the true future weather.
import type { Game } from './sim';
import { demandOf, solarAt, windAt, windCurve, unitUp } from './model';
import { P } from './params';

export interface StripForecast {
  t: number;
  demand: number;
  wind: number;
  solar: number;
  firm: number; // dispatchable capacity expected to be up (thermal, hydro, storage)
  imports: number;
}

export function forecastStrip(game: Game, hours = 24): StripForecast[] {
  const s = game.state;
  const w = game.world;
  const now = s.tick;
  const out: StripForecast[] = [];
  for (let k = 1; k <= hours; k++) {
    const t = now + k;
    w.ensure(t);
    const temp = w.forecast('temp', t, now).mid;
    const wind = w.forecast('wind', t, now).mid;
    const cloud = w.forecast('cloud', t, now).mid;
    let demand = 0;
    for (const c of s.consumers) if (c.active) demand += demandOf(s, w, c, t, { temp, noNoise: true });
    let wv = 0, sv = 0, firm = 0;
    for (const u of s.units) {
      if (u.status !== 'online' || t < u.tripUntil || t < u.maintUntil) continue;
      if (u.type === 'wind') wv += u.mw * windCurve(windAt(w, u.node, t, wind));
      else if (u.type === 'solar') sv += u.mw * solarAt(w, u.node, t, cloud);
      else if (u.type === 'hydro' || u.type === 'battery' || u.type === 'pumped') firm += Math.min(u.mw, u.stored);
      else firm += u.mw;
    }
    out.push({ t, demand, wind: wv, solar: sv, firm, imports: P.interconnectorMW * w.neighbour(now).avail });
  }
  return out;
}

export interface WeatherForecastPoint {
  t: number;
  temp: { mid: number; lo: number; hi: number };
  wind: { mid: number; lo: number; hi: number };
  cloud: { mid: number; lo: number; hi: number };
}

export function weatherForecast(game: Game, hours = 72, step = 3): WeatherForecastPoint[] {
  const w = game.world;
  const now = game.state.tick;
  const out: WeatherForecastPoint[] = [];
  for (let k = 0; k <= hours; k += step) {
    const t = now + k;
    w.ensure(t);
    out.push({ t, temp: w.forecast('temp', t, now), wind: w.forecast('wind', t, now), cloud: w.forecast('cloud', t, now) });
  }
  return out;
}
