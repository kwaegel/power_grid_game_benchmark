// Demand model.
//
// Per tick: base size (grown) x time-of-day shape x seasonal factor x
// temperature factor x price (elasticity) factor x noise.

import { TOWN_GROWTH_PER_YEAR, ELLECTRIFICATION_START_YEAR } from './constants.js';
import { seasonOfTick, yearOfTick } from './weather.js';
import { hashSeed, hashU32 } from './rng.js';

// Deterministic per-(seed, tick, consumer) noise — no shared stream, so
// forecast paths (outlook/strip) never disturb the simulation's RNG.
export function noiseFor(seed, tick, consumerId) {
  const key = `${seed}:${consumerId}`;
  const h1 = hashU32(hashSeed(key, `n1:${tick}`));
  const h2 = hashU32(hashSeed(key, `n2:${tick}`));
  const u1 = Math.max((h1 % 1000000) / 1000000, 1e-12);
  const u2 = (h2 % 1000000) / 1000000;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// Homes: hourly shape (fraction of peak). Index = hour of day.
// Overnight dip ~0.55, breakfast bump, evening peak ~1.4.
export const HOME_SHAPE = [0.58, 0.55, 0.55, 0.55, 0.55, 0.58, 0.78, 0.98, 1.02, 0.88, 0.80, 0.78, 0.82, 0.88, 0.88, 0.92, 1.02, 1.28, 1.42, 1.32, 1.06, 0.76, 0.64, 0.58];
// Factory: nearly flat.
export const FACTORY_SHAPE = [0.97, 0.97, 0.97, 0.96, 0.96, 0.96, 0.96, 0.96, 0.97, 0.97, 0.97, 0.97, 0.97, 0.97, 0.97, 0.97, 0.97, 0.97, 0.98, 0.99, 0.99, 0.98, 0.97, 0.97];

export const SEASON_FACTOR = { spring: 0.90, summer: 1.08, autumn: 0.90, winter: 1.24 };

// Season-specific hour-shape tweaks
export function hourFactor(hour, season, electrifyLevel) {
  let f = HOME_SHAPE[hour];
  if (season === 'summer') {
      // broad afternoon peak (cooling)
      if (hour >= 12 && hour <= 20) f = Math.max(f, 1.15 + (hour === 15 || hour === 16 ? 0.12 : 0));
  }
  if (season === 'winter') {
      // winter sharper evening peak
      if (hour >= 16 && hour <= 21) f = f * 1.10;
  }
  // Electrification: from ~year 9, winter evening peak sharpens faster.
  if (electrifyLevel > 0 && season === 'winter' && hour >= 16 && hour <= 21) {
    f = f * (1 + electrifyLevel * 0.30);
  }
  return f;
}

export function temperatureFactor(temp, highThreshold, lowThreshold, highPerDeg, lowPerDeg) {
  let f = 1.0;
  if (temp < 5) f += (5 - temp) * lowPerDeg;
  else if (temp > 25) f += (temp - 25) * highPerDeg;
  return f;
}

export function demandFactor(tick, consumer, weather, price, fairPrice, growthScale, electrifyLevel, conservationActive, seed = 1) {
  const hour = ((tick % 24) + 24) % 24;
  const season = seasonOfTick(tick);
  const base = consumer.baseDemand; // MW peak at year 0
  const grown = base * Math.pow(1 + consumer.growth, yearOfTick(tick));
  const shape = consumer.isFactory ? FACTORY_SHAPE[hour] : hourFactor(hour, season, electrifyLevel);
  const seasonal = SEASON_FACTOR[season];
  // Temperature sensitivity: homes stronger than factory
  const tempF = consumer.isFactory
    ? temperatureFactor(weather.temp, 25, 5, 0.012, 0.015)
    : temperatureFactor(weather.temp, 25, 5, 0.025, 0.02);
  // Price elasticity (homeostatic): demand * (fair/price)^elasticity
  const priceRatio = fairPrice / Math.max(1, price);
  const elastic = consumer.isFactory ? 0.4 : 0.2;
  const priceF = Math.pow(priceRatio, elastic);
  // Noise: deterministic per (seed, tick, consumer); pure function
  const noise = 1 + noiseFor(seed, tick, consumer.id || 'c') * 0.02;
  let d = grown * shape * seasonal * tempF * priceF * noise;
  if (conservationActive) d *= 0.95;
  return Math.max(0, d * growthScale);
}

export function electrificationLevelFor(year) {
  if (year < ELLECTRIFICATION_START_YEAR) return 0;
  return Math.min(1, (year - ELLECTRIFICATION_START_YEAR + 1) / 5); // ramps to full by ~year 13
}
