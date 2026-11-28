// Plant model: one plant unit.

import { PLANT_TYPES, TICKS_PER_YEAR, GAS_SHORTAGE_CAP_FRAC } from './constants.js';

export function createPlant(type, id, opts = {}) {
  const def = PLANT_TYPES[type];
  return {
    id,
    type,
    size: def.size,
    nodeId: opts.nodeId || null,
    status: 'building',          // building | online | offline | mothballed
    buildTicksLeft: Math.round(def.build_seasons * 144),
    refurbishTicksLeft: 0,
    mothballTicksLeft: 0,
    output: 0,                   // MW this tick (after ramping)
    ageYears: 0,
    storedMWh: 0,
    breakdownsLeft: 0,
    breakdownStartTick: null,
    maintenanceScheduledSeason: null, // season index (0..3) of maintenance
    maintenanceSkipLastSeason: false,
    winterised: false,
    buried: false,               // N/A — line state
  };
}

// Wind curve with storm cut-out
export function windOutput(windMS) {
  const v = windMS;
  if (v < 3) return 0;
  if (v < 4.5) return (v - 3) / 1.5 * 0.55;
  if (v < 8) return 0.55 + (v - 4.5) / 3.5 * 0.45;
  if (v < 12) return 1.0;
  return Math.max(0, 1 - (v - 12) / 6);
}

// Solar curve
export function solarOutput(hour, season, cloud) {
  const dayFraction = { spring: 0.56, summer: 0.683, autumn: 0.50, winter: 0.35 }[season];
  const peak = { spring: 0.72, summer: 1.0, autumn: 0.62, winter: 0.42 }[season];
  const dayLengthHours = dayFraction * 24;
  const startHour = 12 - dayLengthHours / 2;
  const dayHour = hour - startHour;
  if (dayHour < 0 || dayHour > dayLengthHours) return 0;
  const x = dayHour / dayLengthHours;
  const shape = Math.sin(Math.PI * x);
  const clearSky = peak * shape;
  const underCloud = 0.25 + 0.75 * (1 - cloud);
  return Math.max(0, clearSky * underCloud);
}

export function siteWindFactor(nodeId) {
  return { ridge: 1.45, coast: 1.25 }[nodeId] || 1.0;
}

// Thermal capacity reductions when heat wave hits (lines & thermal plants lose ~15%)
export function thermalCapacityFactor(heatWaveActive) {
  return heatWaveActive ? 0.85 : 1.0;
}

export function plantCapacityThisTick(plant, weather, tick, effects) {
  if (plant.status !== 'online') return 0;
  const hour = tick % 24;
  const season = ['spring', 'summer', 'autumn', 'winter'][Math.floor((tick % TICKS_PER_YEAR) / 144)];
  const def = PLANT_TYPES[plant.type];
  // Flood: hydro offline
  if (effects && effects.floodActive && plant.type === 'hydro') return 0;
  // Heat wave: thermal plants lose 15%
  let f = effects && effects.heatWaveActive && (plant.type === 'coal' || plant.type === 'gas' || plant.type === 'nuclear') ? 0.85 : 1.0;
  if (effects && effects.gasShortageActive && plant.type === 'gas') f *= GAS_SHORTAGE_CAP_FRAC;
  // Snow/breakdown/maintenance handled by status, not here
  switch (plant.type) {
    case 'wind': return plant.size * windOutput(weather.wind * siteWindFactor(plant.nodeId));
    case 'solar': {
      let cloudsOut = weather.cloud;
      if (effects && effects.eclipseActive && hour === 12 && tick % 24 === 12) cloudsOut = 1.0;
      return plant.size * solarOutput(hour, season, cloudsOut);
    }
    case 'hydro': return Math.min(plant.size, effects.hydroFlow ?? plant.size);
    case 'battery': return 0; // storage supplied separately, not by capacity
    case 'pumped': return 0;
    default: return plant.size * f;
  }
}

export function plantMinOutput(plant) {
  const def = PLANT_TYPES[plant.type];
  if (!def.minOutput) return 0;
  if (plant.type === 'coal' || plant.type === 'nuclear') {
    return def.minOutput * plant.size;
  }
  return 0;
}

export function capacityForPlant(type) {
  return PLANT_TYPES[type]?.size || 0;
}
