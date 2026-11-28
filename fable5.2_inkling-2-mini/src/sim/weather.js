// Weather: base weather pre-generated for the whole run from the seed.
// Events add per-event overrides to the base weather; the "true" weather is
// base + active event overrides. Forecasts are derived from the true weather
// plus an error that grows with lead time (so they converge on the actual).

import { TICKS_PER_YEAR, TICKS_PER_DAY, SEASONS } from './constants.js';

export function seasonOfTick(tick) {
  return SEASONS[Math.floor((tick % TICKS_PER_YEAR) / 144)];
}
export function yearOfTick(tick) { return Math.floor(tick / TICKS_PER_YEAR); }
export function seasonIndexOfTick(tick) { return Math.floor((tick % TICKS_PER_YEAR) / 144); }
export function ticksFromYearStart(tick) { return tick % TICKS_PER_YEAR; }

// Seasonal averages
const SEASON_TEMP = { spring: 12, summer: 23, autumn: 9, winter: -2 };
const SEASON_WIND = { spring: 5.5, summer: 4.0, autumn: 5.8, winter: 6.5 };
const SEASON_CLOUD = { spring: 0.40, summer: 0.20, autumn: 0.45, winter: 0.55 };
const SEASON_RIVER = { spring: 1.35, summer: 0.55, autumn: 1.0, winter: 0.9 };

// Base weather is generated day-by-day so anomalies persist for several days.
export function generateBaseWeather(rng, ticks) {
  const weather = new Array(ticks);
  let anomaly = 0;
  let wind = 5;
  let cloud = 0.4;
  let river = 1.0;
  for (let tick = 0; tick < ticks; tick++) {
    const hour = tick % 24;
    if (hour === 0) {
      // new day: update slow factors
      const season = seasonOfTick(tick);
      anomaly = anomaly * 0.55 + rng.get('weather').gaussian() * 2.4;
      anomaly = Math.max(-20, Math.min(16, anomaly));
      const wBase = SEASON_WIND[season];
      wind = Math.max(0.5, wBase * (0.7 + 0.65 * Math.abs(rng.get('weather').gaussian())));
      cloud = Math.max(0, Math.min(1, SEASON_CLOUD[season] + rng.get('weather').gaussian() * 0.18));
      river = Math.max(0.1, Math.min(1.6, SEASON_RIVER[season] + rng.get('weather').gaussian() * 0.15));
    }
    const season = seasonOfTick(tick);
    const temp = SEASON_TEMP[season] + anomaly + Math.sin((hour - 14) / 24 * Math.PI * 2) * 3.2;
    // wind smoother within the day
    const windH = wind + rng.get('weather').gaussian() * 0.5;
    const cloudH = Math.max(0, Math.min(1, cloud + rng.get('weather').gaussian() * 0.08));
    const riverH = Math.max(0.1, river + rng.get('weather').gaussian() * 0.05);
    weather[tick] = { temp, wind: Math.max(0, windH), cloud: cloudH, riverFlow: riverH };
  }
  return weather;
}

// Apply event overrides to a base-weather tick. Returns modified weather.
export function applyEventToWeather(base, activeEvents, tick) {
  if (!activeEvents || activeEvents.length === 0) return base;
  let { temp, wind, cloud, riverFlow } = base;
  for (const ev of activeEvents) {
    if (ev.type === 'stillCold') {
      temp -= 8; wind *= 0.15; cloud = Math.max(cloud, 0.92); riverFlow *= 0.85;
    } else if (ev.type === 'heatWave') {
      temp += 8; riverFlow *= 0.45; cloud = Math.min(cloud, 0.25);
    } else if (ev.type === 'gale') {
      wind *= 2.3;
    } else if (ev.type === 'iceStorm') {
      temp -= 6; wind *= 0.7; cloud = Math.max(cloud, 0.75);
    } else if (ev.type === 'drought') {
      riverFlow = Math.min(riverFlow, 0.28);
    } else if (ev.type === 'flood') {
      riverFlow = Math.max(riverFlow, 1.75);
    }
  }
  return { temp, wind, cloud, riverFlow };
}

export function dayOfTick(tick) { return Math.floor(tick / TICKS_PER_DAY); }

// Deterministic pseudo-error in [-1, 1] per field, seeded by (seed, tick).
// Same seed and tick always yield the same error — never an independent
// random draw.
function deterministicError(seed, tick) {
  const x = Math.sin(seed * 127.1 + tick * 311.7) * 43758.5453123;
  const u = x - Math.floor(x);
  const y = Math.sin(seed * 269.5 + tick * 183.3) * 28001.838;
  const v = y - Math.floor(y);
  const z = Math.sin(seed * 113.7 + tick * 278.4) * 18947.578;
  const w = z - Math.floor(z);
  const q = Math.sin(seed * 419.1 + tick * 191.3) * 29184.308;
  const r = q - Math.floor(q);
  return {
    temp: (u - 0.5) * 2,
    wind: (v - 0.5) * 2,
    cloud: (w - 0.5) * 2,
    river: (r - 0.5) * 2,
  };
}

// A forecast is the truth plus an error that grows with lead time.
// At lead 0 the forecast is exact (it IS the true weather).
// As lead grows past ~3 days the error saturates, so the forecast band
// does not keep widening forever.
export function forecastWeather(trueWeather, tick, lead, seed) {
  if (lead <= 0) return { ...trueWeather };
  const t = Math.min(1, lead / 72); // 3 days = 72 ticks
  const e = deterministicError(seed, tick);
  return {
    temp: trueWeather.temp + e.temp * t * 6,
    wind: Math.max(0, trueWeather.wind + e.wind * t * 2.5),
    cloud: Math.max(0, Math.min(1, trueWeather.cloud + e.cloud * t * 0.25)),
    riverFlow: Math.max(0.05, trueWeather.riverFlow + e.river * t * 0.3),
  };
}

