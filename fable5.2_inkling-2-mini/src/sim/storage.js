// Storage dynamics: batteries, pumped storage, hydro reservoirs.
//
// Energy units: MWh (1 tick = 1 hour = 1 MWh per MW of release).
//
// Batteries/pumped: capacity in MWh, releases limited by size (rate) and by
// stored energy. Efficiency 0.85 / 0.75. Release price rises as level falls.
//
// Hydro: reservoir in MWh of water-equivalent; release limited by inflow plus
// stored level; price rises as level falls.

export function storageEfficiency(plant) {
  return plant.type === 'battery' ? 0.85 : plant.type === 'pumped' ? 0.75 : 1.0;
}

export function storageCapacity(plant) {
  return plant.type === 'battery' ? 200 : plant.type === 'pumped' ? 800 : 0;
}

// Battery/pumped release price by level fraction (near-full = 25, near-empty = 80)
export function storageReleasePrice(levelFrac) {
  return 25 + 55 * (1 - Math.max(0, Math.min(1, levelFrac)));
}

// Hydro release price by level fraction (near-full = 15, near-empty = 100)
export function hydroReleasePrice(levelFrac) {
  return 15 + 85 * (1 - Math.max(0, Math.min(1, levelFrac)));
}

export function hydroOutflow(reservoir, riverInflowMW, size) {
  const available = reservoir.level + riverInflowMW; // MWh this tick (MW = MWh/hour)
  return Math.max(0, Math.min(size, available));
}

export function dischargeReservoir(reservoir, riverInflowMW, hydroOutMW, cap) {
  const next = reservoir.level + riverInflowMW - hydroOutMW;
  return Math.max(0, Math.min(cap, next));
}
