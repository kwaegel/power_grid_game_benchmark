// Lumen Valley — main game simulation.
//
// Deterministic: same seed + same actions = same run.
// Everything the player controls is an explicit choice; the rest is simulated.

import {
  TICKS_PER_DAY, DAYS_PER_SEASON, TICKS_PER_SEASON, TICKS_PER_YEAR,
  YEARS_PER_CHARTER, SEASONS,
  START_CASH, START_APPROVAL, START_PRICE,
  PLANT_TYPES,
  STORAGE_CHARGE_PRICE,
  RESERVOIR_CAPACITY,
  INTERCONNECTOR_CAPACITY, IMPORT_PRICE_BASE, EXPORT_PRICE_BASE, IMPORT_PRICE_COLD_MULTIPLIER, COLD_SNAP_IMPORT_FRAC,
  GAS_PRICE_BASE, COAL_PRICE_BASE, GAS_CRISIS_MULTIPLIER,
  CREDIT_LIMIT_LAST_YEAR_INCOME_MULTIPLIER, INTEREST_BASE,
  FAIR_PRICE_DRIFT_PER_YEAR,
  APPROVAL_GAIN_CLEAN_SEASON, APPROVAL_LOSS_PER_LOST_GWH, APPROVAL_BLACKOUT_WINTER_MULT,
  EVENT_START_YEAR,
  SCORE_SERVICE_PER_GWH, SCORE_LOST_LOAD_PER_GWH, SCORE_CHARTER_BONUS,
  REPAIR_CREW_YEARLY_COST, BURIED_LINE_COST_PER_KM, WINTERISE_COST, VEGETATION_YEARLY_COST,
} from './constants.js';
import { NODES, MAP_W, MAP_H, START_LINES, SITE_PLOTS, LINE_MAX_RANGE, LINE_COST_PER_KM, distance } from './map.js';
import { RngSet } from './rng.js';
import { generateBaseWeather, applyEventToWeather, seasonOfTick, yearOfTick, seasonIndexOfTick, forecastWeather } from './weather.js';
import { createPlant, plantCapacityThisTick, plantMinOutput } from './plants.js';
import { solveFlow } from './dispatch.js';
import { demandFactor, electrificationLevelFor } from './demand.js';
import { storageEfficiency, storageCapacity, storageReleasePrice, hydroReleasePrice, hydroOutflow, dischargeReservoir } from './storage.js';

const TOTAL_TICKS = TICKS_PER_YEAR * YEARS_PER_CHARTER;

const EVENT_LABELS = {
  gale: 'High winds — lines at risk',
  stillCold: 'Still cold — wind/solar derated',
  heatWave: 'Heat wave — thermal stress',
  iceStorm: 'Ice storm — lines failing',
  flood: 'Flood — reservoirs swelling',
  drought: 'Drought — river flows low',
  wildfire: 'Wildfire — lines at risk',
  coldSnap: 'Cold snap — winter demand up',
  plantTrip: 'Plant trip — generation out',
  gasShortage: 'Gas shortage — fuel scarce',
  connectionRequest: 'Connection request from a new consumer',
};

const EVENT_TYPES = [
  // { type, dur, severity, windMult, tempBonus, tempDelta, riverFlow, lineFaultProb, plantTripProb, seasons }
  { type: 'gale',      dur: 36,  severity: 1.0, windMult: 2.3, lineFaultProb: 0.5,  plantTripProb: 0.0,  seasons: ['autumn', 'winter'] },
  { type: 'stillCold', dur: 60,  severity: 1.0, windMult: 0.15, lineFaultProb: 0.2, plantTripProb: 0.15, seasons: ['winter'] },
  { type: 'heatWave',  dur: 60,  severity: 1.0, tempBonus: 8,   lineFaultProb: 0.2, plantTripProb: 0.2,  seasons: ['summer'] },
  { type: 'iceStorm',  dur: 48,  severity: 1.0, tempDelta: -6,  lineFaultProb: 0.55, plantTripProb: 0.2,  seasons: ['winter'] },
  { type: 'flood',     dur: 48,  severity: 1.0, riverFlow: 1.75, lineFaultProb: 0.3, plantTripProb: 0.15, seasons: ['spring'] },
  { type: 'drought',   dur: 84,  severity: 1.0, riverFlow: 0.28, lineFaultProb: 0.0, plantTripProb: 0.0,  seasons: ['summer', 'autumn'] },
  { type: 'coldSnap',  dur: 36,  severity: 0.8, windMult: 0.2,  lineFaultProb: 0.1, plantTripProb: 0.1,  seasons: ['winter'] },
  { type: 'gasShortage', dur: 120, severity: 1.0, plantTripProb: 0.0, lineFaultProb: 0.0, seasons: ['spring', 'summer', 'autumn', 'winter'] },
];

function seasonLabel(idx) { return SEASONS[((idx % 4) + 4) % 4]; }

function generateEvents(rng) {
  const events = [];
  // No disasters in the tutorial year (year 1). First scheduled event begins
  // in year EVENT_START_YEAR + 1 (year 2 on Standard).
  let tick = TICKS_PER_YEAR * EVENT_START_YEAR; // first event after the tutorial year
  while (tick < TOTAL_TICKS - 48) {
    const years = tick / TICKS_PER_YEAR;
    const gap = (280 - Math.min(140, years * 11)) + rng.get('events').int(260);
    tick += gap;
    if (tick >= TOTAL_TICKS - 48) break;
    const season = SEASONS[Math.floor((tick % TICKS_PER_YEAR) / TICKS_PER_SEASON)];
    const eligible = EVENT_TYPES.filter(d => d.seasons.includes(season));
    if (eligible.length === 0) continue;
    const def = rng.get('events').pick(eligible);
    events.push({
      tick,
      type: def.type,
      dur: def.dur,
      severity: def.severity * (0.7 + rng.get('events').next() * 0.6) * (1 + years * 0.06),
      windMult: def.windMult,
      tempBonus: def.tempBonus,
      tempDelta: def.tempDelta,
      riverFlow: def.riverFlow,
      lineFaultProb: def.lineFaultProb,
      plantTripProb: def.plantTripProb,
      id: `${def.type}-${tick}`,
      faulted: false,
      severity_text: EVENT_LABELS[def.type] || def.type,
    });
  }
  return events;
}

export class Game {
  constructor({ seed = 1, mode = 'standard' } = {}) {
    this.seed = seed;
    this.mode = mode;
    this.tick = 0;
    this.rng = new RngSet(seed);
    this.baseWeather = generateBaseWeather(this.rng, TOTAL_TICKS);
    this.events = generateEvents(this.rng);
    this.lines = START_LINES.map((l, i) => ({ id: `line-${i}`, a: l.a, b: l.b, cap: l.cap, length: l.length, buried: false, faultTicksLeft: 0, faultStartTick: -1 }));
    this.plants = [];
    this.storage = {};
    this.cash = START_CASH;
    this.approval = START_APPROVAL;
    this.retailPrice = START_PRICE;
    this.fairPrice = START_PRICE;
    this.gasPrice = GAS_PRICE_BASE;
    this.coalPrice = COAL_PRICE_BASE;
    this.importPrice = IMPORT_PRICE_BASE;
    this.exportPrice = EXPORT_PRICE_BASE;
    this.lastYearIncome = START_CASH;
    this.creditLimit = this.lastYearIncome * CREDIT_LIMIT_LAST_YEAR_INCOME_MULTIPLIER;
    this._yearIncome = 0;
    this._seasonIncome = 0;
    this._seasonDemand = 0;
    this._seasonServed = 0;
    this._seasonLost = 0;
    this._seasonRepairs = 0;
    this._seasonRepairsFixedPlants = 0;
    this._consecutiveBlackoutSeasons = 0;
    this._bankruptSeasonsAbove = 0;
    this._lowApprovalSeasons = 0;
    this._yearIndex = 0;
    this._seasonIndex = 0;
    this.lost = null;
    this.result = null;
    this.score = 0;
    this.coalStockpile = 4.0; // weeks
    this.conservationTicksLeft = 0;
    this.conservationCooldown = 0;
    this.interconnectorFlow = 0;
    this.blackoutTicks = 0;
    this.eventsLog = [];
    this.interruptibleFactories = {};
    this.lineFaultsLogged = 0;
    this._currentDemandTotal = 0;
    this._currentServed = 0;
    this._currentLost = 0;
    this.history = [];
    this.winterUtil = []; // per-winter-year max utilization (demand/capacity)
    this.yearStats = []; // per-year { served, lost, hours }
    this.lastRepairsThisSeason = 0;
    this.lastUpkeepThisSeason = 0;
    this.repairCrewCount = 0;
    this._lastSeasonActiveEvents = [];
    this._eventsLogIndex = 0; // for dedupe
    this._builtGasThisYear = false;
    this._builtWind = false;
    this._builtSolar = false;
    this._builtBattery = false;
    this._builtHydro2 = false;
    this._builtPumped = false;
    this._builtCoal2 = false;
    this._builtNuclear = false;
    this._builtGas2 = false;
    this._builtGas3 = false;
    this._builtHydro = false;
    this._builtMine = false;
    this._builtLines = false;
    this._coalRefurbished = false;
    this.cashLedger = [];        // {tick, label, amount} since last season boundary
    this._approvalDelta = { cleanSeason: 0, lostLoad: 0, price: 0, blackout: 0 };

    this._initialPlants();
  }

  _initialPlants() {
    // Blackstart: 200 MW coal plant (25 years into life), 100 MW gas, 80 MW hydro dam.
    const coal = createPlant('coal', 'coal-1', { nodeId: 'coal' });
    coal.status = 'online';
    coal.buildTicksLeft = 0;
    coal.output = 80;
    coal.ageYears = 25;
    this.plants.push(coal);
    const gas = createPlant('gas', 'gas-1', { nodeId: 'gas' });
    gas.status = 'online';
    gas.buildTicksLeft = 0;
    gas.output = 0;
    gas.ageYears = 0;
    this.plants.push(gas);
    const hydro = createPlant('hydro', 'hydro-1', { nodeId: 'hydro' });
    hydro.size = 80;
    hydro.status = 'online';
    hydro.buildTicksLeft = 0;
    hydro.output = 0;
    hydro.ageYears = 0;
    this.plants.push(hydro);
    this._ensureStorage(hydro);
  }

  // ------------------------------------------------------------------
  // Construction
  // ------------------------------------------------------------------
  addPlant(type, nodeId, size = null) {
    const def = PLANT_TYPES[type];
    if (!def) return null;
    const plot = SITE_PLOTS[nodeId] || 0;
    const used = this.plants.filter(p => p.nodeId === nodeId && p.status !== 'mothballed' && p.status !== 'dead').length;
    if (used >= plot) return null;
    const cost = Math.round(def.cost * ((size || def.size) / def.size));
    // Allow borrowing up to the credit limit (debt = -cash, bounded by creditLimit)
    const plannedDebt = Math.max(0, -(this.cash - cost));
    if (plannedDebt > this.creditLimit) return null;
    this.cash -= cost;
    this._recordCash('Construction', -cost);
    const id = `${type}-${this.plants.length + 1}-${this.tick}`;
    const plant = createPlant(type, id, { nodeId });
    plant.size = size || def.size;
    plant.status = 'building';
    plant.buildTicksLeft = Math.round(def.build_seasons * TICKS_PER_SEASON);
    this._ensureStorage(plant);
    this.plants.push(plant);
    return plant;
  }

  _ensureStorage(plant) {
    if (!plant) return;
    if (plant.type !== 'hydro' && plant.type !== 'battery' && plant.type !== 'pumped') return;
    if (this.storage[plant.id]) return;
    const cap = storageCapacity(plant);
    if (plant.type === 'hydro') {
      this.storage[plant.id] = { level: RESERVOIR_CAPACITY * 0.6, cap: RESERVOIR_CAPACITY, riverFlow: 0 };
    } else if (plant.type === 'pumped') {
      this.storage[plant.id] = { level: cap * 0.6, cap, riverFlow: 0 };
    } else {
      this.storage[plant.id] = { level: 0, cap, riverFlow: 0 };
    }
  }
  buildPlant(type, nodeId, size = null) { return this.addPlant(type, nodeId, size); }

  _completeProjects() {
    for (const p of this.plants) {
      if (p.status !== 'building') continue;
      p.buildTicksLeft--;
      if (p.buildTicksLeft <= 0) {
        p.status = 'online';
        p.buildTicksLeft = 0;
      }
    }
  }

  refurbishPlant(plantId) {
    const plant = this.plants.find(p => p.id === plantId);
    if (!plant) return false;
    const def = PLANT_TYPES[plant.type];
    const cost = Math.round(def.cost * (def.refurbFactor || 0.4));
    if (this.cash < cost) return false;
    this.cash -= cost;
    this._recordCash('Refurbishment', -cost);
    plant.ageYears = 0;
    plant.refurbishTicksLeft = Math.round(0.5 * TICKS_PER_YEAR);
    plant.status = 'refurbishing';
    return true;
  }

  mothballPlant(plantId) {
    const plant = this.plants.find(p => p.id === plantId);
    if (!plant) return false;
    plant.status = 'mothballed';
    plant.mothballTicksLeft = 0;
    return true;
  }

  resumePlant(plantId) {
    const plant = this.plants.find(p => p.id === plantId);
    if (!plant) return false;
    plant.status = 'building';
    plant.buildTicksLeft = Math.max(1, plant.buildTicksLeft || 1);
    return true;
  }

  winterisePlant(plantId) {
    const plant = this.plants.find(p => p.id === plantId);
    if (!plant || plant.winterised) return false;
    if (this.cash < WINTERISE_COST) return false;
    this.cash -= WINTERISE_COST;
    this._recordCash('Winterising', -WINTERISE_COST);
    plant.winterised = true;
    return true;
  }

  // ------------------------------------------------------------------
  // Lines
  // ------------------------------------------------------------------
  addLine(a, b, cap, length) {
    const d = distance(a, b);
    if (d > LINE_MAX_RANGE) return false;
    const already = this.lines.find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a));
    if (already) return false;
    const len = length || Math.round(d);
    const cost = len * LINE_COST_PER_KM;
    if (this.cash < cost) return false;
    this.cash -= cost;
    this._recordCash('Line build', -cost);
    this.lines.push({ id: `line-${this.lines.length}`, a, b, cap, length: len, buried: false, faultTicksLeft: 0, faultStartTick: -1 });
    return true;
  }

  upgradeLine(lineId, newCap) {
    const line = this.lines.find(l => l.id === lineId);
    if (!line) return false;
    if (newCap <= line.cap || newCap > 220) return false;
    const cost = (newCap - line.cap) * LINE_COST_PER_KM * 2;
    if (this.cash < cost) return false;
    this.cash -= cost;
    this._recordCash('Line upgrade', -cost);
    line.cap = newCap;
    return true;
  }

  buryLine(lineId) {
    const line = this.lines.find(l => l.id === lineId);
    if (!line || line.buried) return false;
    const cost = line.length * BURIED_LINE_COST_PER_KM;
    if (this.cash < cost) return false;
    this.cash -= cost;
    this._recordCash('Line bury', -cost);
    line.buried = true;
    return true;
  }

  // ------------------------------------------------------------------
  // Price / conservation / contracts
  // ------------------------------------------------------------------
  setPrice(price) {
    this.retailPrice = Math.max(5, price);
    return true;
  }

  setConservation(active) {
    if (!active) return true;
    if (this.conservationCooldown > 0) return false;
    this.conservationTicksLeft = 24;
    this.conservationCooldown = TICKS_PER_SEASON * 4; // 4 seasons
    return true;
  }

  acceptInterruptibleContract(consumerId, retainer = 25_000) {
    this.interruptibleFactories[consumerId] = retainer;
    return true;
  }

  fireContract(consumerId) {
    if (this.interruptibleFactories[consumerId] !== undefined) {
      delete this.interruptibleFactories[consumerId];
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------
  // Consumers (towns + factories)
  // ------------------------------------------------------------------
  _consumers() {
    const out = [];
    for (const [id, node] of Object.entries(NODES)) {
      if (node.kind === 'town') out.push({ id, baseDemand: node.baseDemand, growth: node.growth, isFactory: false, population: node.population || 0 });
      else if (node.kind === 'factory') out.push({ id, baseDemand: node.baseDemand, growth: node.growth, isFactory: true, population: 0 });
    }
    return out;
  }

  // ------------------------------------------------------------------
  // Weather & events
  // ------------------------------------------------------------------
  _weatherAt(tick) {
    const base = this.baseWeather[tick] || this.baseWeather[this.baseWeather.length - 1];
    const active = this._activeEvents(tick);
    return applyEventToWeather(base, active, tick);
  }

  // Forecast for a future tick: true weather plus an error that grows with
  // lead time. Never an independent random draw — deterministic given (seed, tick).
  forecastAt(tick) {
    const lead = tick - this.tick;
    if (lead <= 0) return this._weatherAt(tick);
    return forecastWeather(this._weatherAt(tick), tick, lead, this.seed);
  }

  // Human-readable cause of a shortfall, or null when none.
  _shortfallCause() {
    if (!(this._currentLost > 0.01)) return null;
    const faulted = this.lines.find(l => l.faultTicksLeft > 0);
    if (faulted) return `line ${faulted.a}↔${faulted.b} is down`;
    let fullest = null, fullestRatio = 0;
    for (const line of this.lines) {
      const cap = this._lineCap(line);
      if (cap <= 0) continue;
      const ratio = Math.abs(this.lineFlow(line.id)) / cap;
      if (ratio > fullestRatio) { fullestRatio = ratio; fullest = line; }
    }
    if (fullest && fullestRatio >= 0.95) return `line ${fullest.a}↔${fullest.b} is full`;
    return 'not enough generation';
  }

  _activeEvents(tick) {
    return this.events.filter(ev => tick >= ev.tick && tick < ev.tick + ev.dur);
  }

  _eventEffects(active) {
    // Cold-snap-style winter events make the interconnector dearer and scarcer
    // (design subtle: imports are unreliable exactly when the player needs them).
    const e = { heatWaveActive: false, eclipseActive: false, floodActive: false, stillColdActive: false, droughtActive: false, galeActive: false, coldSnapActive: false, gasShortageActive: false };
    for (const ev of active) {
      if (ev.type === 'heatWave') e.heatWaveActive = true;
      if (ev.type === 'stillCold') e.stillColdActive = true;
      if (ev.type === 'flood') e.floodActive = true;
      if (ev.type === 'drought') e.droughtActive = true;
      if (ev.type === 'gale') e.galeActive = true;
      if (ev.type === 'coldSnap' || ev.type === 'stillCold' || ev.type === 'iceStorm') e.coldSnapActive = true;
      if (ev.type === 'gasShortage') e.gasShortageActive = true;
    }
    return e;
  }

  _lineCap(line) {
    if (line.faultTicksLeft > 0) return 0;
    return line.cap * (line.buried ? 1.15 : 1.0);
  }

  // ------------------------------------------------------------------
  // Plant capacity & marginals
  // ------------------------------------------------------------------
  _lineFlowAfter(line, totalFlow) { return totalFlow; }

  /** Current line flow in MW for a given line id (0 if unknown). */
  lineFlow(lineId) {
    if (!this._lastLineFlows) return 0;
    const line = this.lines.find(l => l.id === lineId);
    if (!line) return 0;
    const key = `${line.a}|${line.b}`;
    if (this._lastLineFlows.has(key)) return this._lastLineFlows.get(key);
    const rev = `${line.b}|${line.a}`;
    if (this._lastLineFlows.has(rev)) return -this._lastLineFlows.get(rev);
    return 0;
  }

  _plantCost(plant, actual, weather, effects) {
    if (plant.type === 'battery' || plant.type === 'pumped') {
      const res = this.storage[plant.id];
      const cap = storageCapacity(plant);
      const level = res ? res.level : 0;
      return storageReleasePrice(cap ? level / cap : 0);
    }
    if (plant.type === 'hydro') {
      const res = this.storage[plant.id];
      const levelFrac = res ? res.level / Math.max(1, RESERVOIR_CAPACITY) : 1;
      return hydroReleasePrice(levelFrac);
    }
    if (plant.type === 'gas') return this.gasPrice * (effects && effects.gasShortageActive ? GAS_CRISIS_MULTIPLIER : 1);
    if (plant.type === 'coal') return this.coalPrice;
    if (plant.type === 'nuclear') return 6;
    return 0;
  }

  _capacityForPlant(plant, weather, effects, tick, storageLevel) {
    if (plant.status !== 'online') return 0;
    if (plant.type === 'battery' || plant.type === 'pumped') {
      const res = this.storage[plant.id] || { level: 0 };
      const avail = Math.min(plant.size, res.level || 0);
      return avail;
    }
    if (plant.type === 'hydro') {
      const res = this.storage[plant.id] || { level: RESERVOIR_CAPACITY * 0.6 };
      const river = weather.riverFlow;
      const flow = hydroOutflow(res, river * plant.size, plant.size);
      return Math.min(plant.size, flow);
    }
    return plantCapacityThisTick(plant, weather, tick, effects);
  }

  // ------------------------------------------------------------------
  // LP supplies
  // ------------------------------------------------------------------
  _suppliesForState(actualOutputs, weather, effects, tick) {
    const supplies = [];
    const importCap = this._importCap(effects);
    if (importCap > 0) {
      const importCost = effects && effects.coldSnapActive ? this.importPrice * IMPORT_PRICE_COLD_MULTIPLIER : this.importPrice;
      supplies.push({ key: '__interconnector__', siteId: 'interconnector', cap: importCap, cost: importCost });
    }
    for (const plant of this.plants) {
      if (plant.status !== 'online') continue;
      const cap = actualOutputs.get(plant.id) || 0;
      if (cap <= 0) continue;
      const cost = this._plantCost(plant, cap, weather, effects);
      supplies.push({ key: plant.id, siteId: plant.nodeId, cap, cost });
    }
    return supplies;
  }

  _importCap(effects) {
    if (effects && effects.coldSnapActive) return Math.round(INTERCONNECTOR_CAPACITY * COLD_SNAP_IMPORT_FRAC);
    return INTERCONNECTOR_CAPACITY;
  }

  _interruptibleCostMap() {
    const map = {};
    for (const consumerId of Object.keys(this.interruptibleFactories || {})) {
      map[consumerId] = 150;
    }
    return map;
  }

  // ------------------------------------------------------------------
  // Charging & exports
  // ------------------------------------------------------------------
  _storageCharging(actualByPlant, lpSiteDelivered, weather, effects) {
    // Per site: surplus = actual - delivered (after LP)
    const bySite = new Map();
    for (const [pid, actual] of actualByPlant) {
      const p = this.plants.find(pl => pl.id === pid);
      if (!p) continue;
      bySite.set(p.nodeId, (bySite.get(p.nodeId) || 0) + actual);
    }
    for (const [pid, used] of lpSiteDelivered) {
      const p = this.plants.find(pl => pl.id === pid);
      if (!p) continue;
      bySite.set(p.nodeId, (bySite.get(p.nodeId) || 0) - used);
    }
    const results = [];
    for (const [siteId, surplus] of bySite) {
      if (surplus <= 0) continue;
      const storages = this.plants.filter(p => p.nodeId === siteId && (p.type === 'battery' || p.type === 'pumped') && p.status === 'online');
      if (storages.length === 0) continue;
      // Charge from surplus whenever it exists (storage is always worth it at the site)
      const cheapestCost = this._siteCheapestCost(siteId, actualByPlant, weather, effects);
      if (cheapestCost > 100 && surplus < 10) continue;  // skip only if surplus minuscule and cost high
      for (const s of storages) {
        const res = this.storage[s.id] || (this.storage[s.id] = { level: 0, cap: storageCapacity(s), riverFlow: 0 });
        const remaining = storageCapacity(s) - res.level;
        const charge = Math.min(remaining, surplus, s.size);
        if (charge <= 0) continue;
        res.level = Math.min(storageCapacity(s), res.level + charge * storageEfficiency(s));
        results.push({ plant: s, chargeMW: charge });
        bySite.set(siteId, bySite.get(siteId) - charge);
        if (bySite.get(siteId) <= 0) break;
      }
    }
    return results;
  }

  _siteCheapestCost(siteId, actualByPlant, weather, effects) {
    let min = Infinity;
    for (const plant of this.plants) {
      if (plant.nodeId !== siteId) continue;
      if (plant.status !== 'online') continue;
      const actual = actualByPlant.get(plant.id) || 0;
      if (actual <= 0) continue;
      const cost = this._plantCost(plant, actual, weather, effects);
      if (cost < min) min = cost;
    }
    return min === Infinity ? 0 : min;
  }

  _exportSurplus(siteSurplus, actualByPlant, weather) {
    let total = 0;
    for (const [siteId, surplus] of siteSurplus) {
      if (surplus <= 0) continue;
      const remaining = Math.max(0, INTERCONNECTOR_CAPACITY - Math.max(0, this.interconnectorFlow));
      const exportMw = Math.min(surplus, remaining);
      if (exportMw <= 0) continue;
      total += exportMw;
      siteSurplus.set(siteId, surplus - exportMw);
    }
    if (total > 0) {
      this.cash += total * this.exportPrice;
      this.interconnectorFlow = -total;
      this._recordCash('Exports', total * this.exportPrice);
    } else {
      this.interconnectorFlow = 0;
    }
    return total;
  }

  _importSurplus(actualOutputs, lpSiteDelivered, effects) {
    // Import flow = how much the LP imported via interconnector
    const interconnectorUsed = Math.max(0, -(this.interconnectorFlow || 0));
    // The LP's interconnector supply is "interconnector" key — we'll recompute directly
    return interconnectorUsed;
  }

  // ------------------------------------------------------------------
  // Cash ledger & breakdowns
  // ------------------------------------------------------------------
  _recordCash(label, amount) {
    if (!amount) return;
    this.cashLedger.push({ tick: this.tick, label, amount });
    if (this.cashLedger.length > 500) this.cashLedger.shift();
  }

  cashBreakdown() {
    const out = {};
    let net = 0;
    for (const e of this.cashLedger) {
      out[e.label] = (out[e.label] || 0) + e.amount;
      net += e.amount;
    }
    return { items: out, net, cash: this.cash };
  }

  approvalBreakdown() {
    const d = this._approvalDelta;
    return { ...d, net: (d.cleanSeason || 0) + (d.lostLoad || 0) + (d.price || 0) + (d.blackout || 0) };
  }

  // ------------------------------------------------------------------
  // Season / year
  // ------------------------------------------------------------------
  _seasonEnd(t) {
    const seasonLost = this._seasonLost;
    const seasonServed = this._seasonServed;
    const seasonDemand = this._seasonDemand || 1;

    const lostGWh = seasonLost / 1000;
    const servedGWh = seasonServed / 1000;

    // Approval
    const cleanSeason = seasonLost < 3000 ? APPROVAL_GAIN_CLEAN_SEASON : 0;
    if (cleanSeason) this.approval += cleanSeason;
    const lostLoadDelta = -lostGWh * APPROVAL_LOSS_PER_LOST_GWH;
    this.approval -= lostGWh * APPROVAL_LOSS_PER_LOST_GWH;
    // Price vs fair: above fair costs approval, below fair earns it at half the rate
    const priceGap = this.retailPrice - this.fairPrice;
    let priceDelta = 0;
    if (priceGap > 0) {
      priceDelta = -priceGap * 0.5;
      this.approval -= priceGap * 0.5;
    } else if (priceGap < 0) {
      priceDelta = (-priceGap) * 0.25;
      this.approval += (-priceGap) * 0.25;
    }
    const wIndex = seasonIndexOfTick(t);
    let blackoutDelta = 0;
    if (seasonLost > 3000) {
      const mult = wIndex === 3 ? APPROVAL_BLACKOUT_WINTER_MULT : 1;
      blackoutDelta = -2 * mult;
      this.approval -= 2 * mult;
    }
    this._approvalDelta = { cleanSeason, lostLoad: lostLoadDelta, price: priceDelta, blackout: blackoutDelta };
    this.approval = Math.max(0, Math.min(100, this.approval));

    // Fired by board: approval at/below 15 for two consecutive seasons, or 0 at any time
    if (this.approval <= 0) {
      this.lost = 'fired';
      this.result = 'loss';
    } else if (this.approval <= 15) {
      this._lowApprovalSeasons = (this._lowApprovalSeasons || 0) + 1;
      if (this._lowApprovalSeasons >= 2) {
        this.lost = 'fired';
        this.result = 'loss';
      }
    } else {
      this._lowApprovalSeasons = 0;
    }

    // Fair price drift
    const fairDrift = FAIR_PRICE_DRIFT_PER_YEAR / 4;
    this.fairPrice = Math.max(20, this.fairPrice + fairDrift - 0.05 * Math.max(0, this.retailPrice - this.fairPrice));

    // Repairs payment
    const repairs = this._seasonRepairs;
    this.cash -= repairs;
    this.lastRepairsThisSeason = repairs;
    this._recordCash('Repairs (season)', -repairs);

    // Upkeep payment
    const upkeep = this._upkeepCostPerSeason();
    this.cash -= upkeep;
    this.lastUpkeepThisSeason = upkeep;
    this._recordCash('Upkeep', -upkeep);

    // Interest on debt
    if (this.cash < 0) {
      const debt = -this.cash;
      const interest = debt * INTEREST_BASE / 4;
      this.cash -= interest;
      this._recordCash('Interest', -interest);
    }

    // Score bookkeeping: season net points x approval multiplier
    const seasonPoints = servedGWh * SCORE_SERVICE_PER_GWH + lostGWh * SCORE_LOST_LOAD_PER_GWH;
    this.score += Math.round(seasonPoints * (0.5 + this.approval / 100));

    // Coal refill (weekly) — 4 weeks
    this.coalStockpile = Math.min(this.coalStockpile + 4 * 0.25, 16);

    // Season counter & year boundary
    this._seasonIndex = (this._seasonIndex + 1) % 4;
    const seasonIdx = seasonIndexOfTick(t);
    if (seasonIdx === 0) {
      // Year boundary: increment plant ages; dead plants retire
      for (const pl of this.plants) {
        if (pl.status === 'mothballed' || pl.status === 'dead') continue;
        if (pl.refurbishTicksLeft > 0) continue;
        pl.ageYears = (pl.ageYears + 1) % 60;
        const def = PLANT_TYPES[pl.type];
        const life = (def && def.life) || 30;
        if (pl.ageYears >= life) {
          pl.status = 'dead';
          pl.output = 0;
          pl.breakdownsResetTicksLeft = 0;
          this.eventsLog.push({ tick: t, type: 'plantDead', text: `${pl.type} retired (age ${pl.ageYears})` });
        }
      }
      // triggers next
      this._builtGasThisYear = false;
      // Year boundary: lastYearIncome = income this year (4 seasons total)
      this.lastYearIncome = Math.max(1, this._yearIncome);
      this.creditLimit = this.lastYearIncome * CREDIT_LIMIT_LAST_YEAR_INCOME_MULTIPLIER;
      this._yearIncome = 0;
      // Interruptible retainers paid once per year
      for (const [consumerId, retainer] of Object.entries(this.interruptibleFactories)) {
        this.cash += retainer;
        this._recordCash('Retainers', retainer);
      }
    }

    // Bankruptcy
    const debt = Math.max(0, -this.cash);
    if (debt > this.creditLimit) {
      this._bankruptSeasonsAbove++;
      if (this._bankruptSeasonsAbove >= 1) {
        this.lost = 'bankrupt';
        this.result = 'loss';
      }
    } else {
      this._bankruptSeasonsAbove = 0;
    }

    // Reset accumulators
    this._seasonIncome = 0;
    this._seasonDemand = 0;
    this._seasonServed = 0;
    this.cashLedger = this.cashLedger.slice(-200);
    this._seasonLost = 0;
    this._seasonRepairs = 0;
  }

  _upkeepCostPerSeason() {
    let total = 0;
    for (const plant of this.plants) {
      if (plant.status !== 'online') continue;
      const def = PLANT_TYPES[plant.type];
      total += def.upkeep / 4;
    }
    for (const line of this.lines) total += 25_000; // $25k/line/season
    total += this.repairCrewCount * REPAIR_CREW_YEARLY_COST / 4;
    return total;
  }

  // ------------------------------------------------------------------
  // Events: line faults & plant trips
  // ------------------------------------------------------------------
  _applyEventLineFaults(active, t) {
    const lines = this.lines.filter(l => l.faultTicksLeft <= 0 && l.buried === false);
    if (lines.length === 0) return;
    for (const ev of active) {
      if (ev.faulted) continue;
      const rng = this.rng.get('events');
      const fire = rng.next() < ev.lineFaultProb;
      if (!fire) { ev.faulted = true; continue; }
      ev.faulted = true;
      const pickCount = ev.type === 'iceStorm' ? 2 : 1;
      for (let i = 0; i < pickCount; i++) {
        const target = lines[rng.int(lines.length)];
        if (!target) continue;
        const faultTicks = Math.max(4, Math.round(ev.dur * ev.severity * 0.5));
        target.faultTicksLeft = faultTicks;
        target.faultStartTick = t;
        this.eventsLog.push({ tick: t, type: 'lineFault', severity: ev.severity, severity_text: `Line ${target.a}↔${target.b} out for ~${faultTicks}h` });
        if (this.eventsLog.length > 200) this.eventsLog.shift();
      }
    }
  }

  _applyEventPlantTrips(active, t) {
    for (const ev of active) {
      if (ev.plantTripProb <= 0) continue;
      const rng = this.rng.get('events');
      if (rng.next() > ev.plantTripProb * 0.5) continue; // about half chance per tick per event
      const online = this.plants.filter(p => p.status === 'online' && !p.winterised && p.type !== 'battery' && p.type !== 'pumped');
      if (online.length === 0) continue;
      const plant = online[rng.int(online.length)];
      plant.status = 'breakdown';
      plant.breakdownStartTick = t;
      plant.breakdownsResetTicksLeft = Math.round(26 + rng.next() * 30);
      this.eventsLog.push({ tick: t, type: 'plantTrip', severity: ev.severity, severity_text: `${plant.type} plant (${plant.nodeId}) out for ~${plant.breakdownsResetTicksLeft}h` });
      if (this.eventsLog.length > 200) this.eventsLog.shift();
    }
  }

  // ------------------------------------------------------------------
  // Main tick
  // ------------------------------------------------------------------
  tickOne() {
    if (this.result) return this.getState();
    const t = this.tick;
    const active = this._activeEvents(t);
    const effects = this._eventEffects(active);
    const weather = this._weatherAt(t);
    const electrify = electrificationLevelFor(yearOfTick(t));
    const conservationActive = this.conservationTicksLeft > 0;

    // ---- construction
    this._completeProjects();

    // ---- capacities
    const capacities = new Map();
    const provisionalOutputs = new Map();
    for (const plant of this.plants) {
      if (plant.status !== 'online') { capacities.set(plant.id, 0); provisionalOutputs.set(plant.id, 0); continue; }
      const cap = this._capacityForPlant(plant, weather, effects, t);
      capacities.set(plant.id, cap);
      provisionalOutputs.set(plant.id, cap);
    }

    // ---- demand
    const cons = this._consumers();
    const demands = {};
    for (const consumer of cons) {
      demands[consumer.id] = demandFactor(t, consumer, weather, this.retailPrice, this.fairPrice, 1, electrify, conservationActive, this.seed);
    }

    // ---- LP pass 1 (cap = availability)
    const linesForLp = this.lines.map(l => ({ a: l.a, b: l.b, cap: this._lineCap(l), length: l.length }));
    const supplies1 = this._suppliesForState(provisionalOutputs, weather, effects, t);
    const lp1 = solveFlow({ lines: linesForLp, supplies: supplies1, demands, interruptibleFactories: this._interruptibleCostMap() });

    // ---- final outputs (ramp, min-out, stored energy, hydro flow)
    const finalOutputs = new Map();
    for (const plant of this.plants) {
      if (plant.status !== 'online') { finalOutputs.set(plant.id, 0); continue; }
      const cap = capacities.get(plant.id) || 0;
      const delivered = lp1.siteDelivered.get(plant.id) || 0;
      const def = PLANT_TYPES[plant.type];
      const rampRate = def.rampPerTick * plant.size;
      const minOut = plantMinOutput(plant);
      let actual = delivered;
      // ramp-down limit (don't drop faster than ramp rate)
      actual = Math.max(actual, plant.output - rampRate);
      // ramp-up limit
      actual = Math.min(actual, plant.output + rampRate);
      // thermal min-out
      if (plant.type === 'coal' || plant.type === 'nuclear') {
        actual = Math.max(actual, minOut);
      }
      // capacity clamp
      actual = Math.max(0, Math.min(cap, actual));
      // storage: clamp to stored energy
      if (plant.type === 'battery' || plant.type === 'pumped') {
        const res = this.storage[plant.id];
        const stored = res ? Math.min(res.level, storageCapacity(plant)) : 0;
        actual = Math.min(actual, stored);
        if (res && actual > 0) {
          // Decrement stored level by the discharged energy (1 MW = 1 MWh per tick)
          res.level = Math.max(0, res.level - actual);
        }
      }
      if (plant.type === 'hydro') {
        const res = this.storage[plant.id] || { level: RESERVOIR_CAPACITY * 0.6 };
        const river = weather.riverFlow;
        const flow = hydroOutflow(res, river * plant.size, plant.size);
        actual = Math.min(actual, flow);
      }
      finalOutputs.set(plant.id, actual);
      plant.output = actual;
    }

    // ---- LP pass 2 (supply = actual)
    const supplies2 = this._suppliesForState(finalOutputs, weather, effects, t);
    const lp = solveFlow({ lines: linesForLp, supplies: supplies2, demands, interruptibleFactories: this._interruptibleCostMap() });
    this._lastLineFlows = lp.lineFlows;

    // ---- scoring per tick
    let totalDelivered = 0;
    let totalServed = 0;
    let totalLost = 0;
    const droppedPerConsumer = {};
    for (const [pid, used] of lp.siteDelivered) totalDelivered += used;
    for (const consumer of cons) {
      const served = lp.served[consumer.id] || 0;
      const dropped = lp.dropped[consumer.id] || 0;
      droppedPerConsumer[consumer.id] = dropped;
      totalServed += served;
      totalLost += Math.max(0, (demands[consumer.id] || 0) - served - dropped);
    }
    const demandTotal = Object.values(demands).reduce((a, b) => a + b, 0);

    // Charging
    const chargingResults = this._storageCharging(finalOutputs, lp.siteDelivered, weather, effects);

    // Surplus per site
    const siteSurplus = new Map();
    for (const [pid, actual] of finalOutputs) {
      const p = this.plants.find(pl => pl.id === pid);
      if (!p) continue;
      siteSurplus.set(p.nodeId, (siteSurplus.get(p.nodeId) || 0) + actual);
    }
    for (const [pid, used] of lp.siteDelivered) {
      const p = this.plants.find(pl => pl.id === pid);
      if (!p) continue;
      siteSurplus.set(p.nodeId, (siteSurplus.get(p.nodeId) || 0) - used);
    }
    for (const r of chargingResults) {
      siteSurplus.set(r.plant.nodeId, (siteSurplus.get(r.plant.nodeId) || 0) - r.chargeMW);
    }

    // Export
    this._exportSurplus(siteSurplus, finalOutputs, weather);

    // Hydro reservoir bookkeeping
    for (const plant of this.plants) {
      if (plant.type !== 'hydro' || plant.status !== 'online') continue;
      const res = this.storage[plant.id] || (this.storage[plant.id] = { level: RESERVOIR_CAPACITY * 0.6, cap: RESERVOIR_CAPACITY, riverFlow: 0 });
      const river = weather.riverFlow;
      const hydroOut = hydroOutflow(res, river * plant.size, plant.size);
      res.level = dischargeReservoir(res, river * plant.size, hydroOut, RESERVOIR_CAPACITY);
      res.riverFlow = river;
    }

    // Economy
    const income = totalServed * this.retailPrice;
    this.cash += income;
    this._seasonIncome += income;
    this._yearIncome += income;
    this._recordCash('Income (served)', income);

    // Interruptible contract drop cost: charge the player $150 per MWh dropped
    for (const consumer of cons) {
      const dropped = droppedPerConsumer[consumer.id] || 0;
      if (dropped > 0 && this.interruptibleFactories[consumer.id] !== undefined) {
        this.cash -= dropped * 150;
        this._recordCash('Dropped (interruptible)', -dropped * 150);
      }
    }

    // Repairs (breakdown plants)
    for (const plant of this.plants) {
      if (plant.status !== 'breakdown') continue;
      plant.breakdownsResetTicksLeft = (plant.breakdownsResetTicksLeft || 0) - 1;
      if (plant.breakdownsResetTicksLeft <= 0) {
        plant.status = 'online';
        plant.breakdownsResetTicksLeft = undefined;
        plant.breakdownStartTick = null;
        // Repair cost ~3% of plant cost
        const def = PLANT_TYPES[plant.type];
        const cost = Math.round(def.cost * 0.03);
        this.cash -= cost;
        this._seasonRepairs += cost;
        this._recordCash('Repairs', -cost);
        this.eventsLog.push({ tick: t, type: 'plantRepair', severity: 0, severity_text: `${plant.type} plant repaired (~${cost.toLocaleString('en-US')})` });
        if (this.eventsLog.length > 200) this.eventsLog.shift();
      }
    }

    // Refurbishment ticks
    for (const plant of this.plants) {
      if (plant.status !== 'refurbishing') continue;
      plant.refurbishTicksLeft = (plant.refurbishTicksLeft || 0) - 1;
      if (plant.refurbishTicksLeft <= 0) {
        plant.status = 'online';
        plant.refurbishTicksLeft = 0;
      }
    }

    // Line fault ticks
    for (const line of this.lines) {
      if (line.faultTicksLeft > 0) {
        line.faultTicksLeft--;
        if (line.faultTicksLeft === 0) {
          line.faultStartTick = -1;
          this.eventsLog.push({ tick: t, type: 'lineRestored', severity: 0, severity_text: `Line ${line.a}↔${line.b} restored` });
          if (this.eventsLog.length > 200) this.eventsLog.shift();
        }
      }
    }

    // Accumulators
    this._seasonDemand += demandTotal;
    this._seasonServed += totalServed;
    this._seasonLost += totalLost;

    // Events log — log new events this tick
    for (const ev of active) {
      if (!ev.loggedThisEvent) {
        ev.loggedThisEvent = true;
        this.eventsLog.push({ tick: t, type: 'eventStart', severity: ev.severity, severity_text: this._eventSeverityText(ev) });
        if (this.eventsLog.length > 200) this.eventsLog.shift();
      }
    }

    // Line faults & plant trips (once per event)
    this._applyEventLineFaults(active, t);
    this._applyEventPlantTrips(active, t);

    // Conservation tick-down
    if (this.conservationTicksLeft > 0) this.conservationTicksLeft--;
    if (this.conservationCooldown > 0) this.conservationCooldown--;

    // Season-end
    if (t > 0 && t % TICKS_PER_SEASON === 0) {
      this._seasonEnd(t);
    }

    // Tick advance
    this.tick = t + 1;

    if (totalLost > 0) this.blackoutTicks++;

    // History
    this.history.push({
      tick: t,
      date: this._dateString(t),
      season: seasonOfTick(t),
      hour: t % 24,
      demand: demandTotal,
      served: totalServed,
      lost: totalLost,
      price: this.retailPrice,
      fairPrice: this.fairPrice,
      approval: this.approval,
      cash: this.cash,
      interconnector: this.interconnectorFlow,
    });
    if (this.history.length > 200) this.history.shift();

    // Per-year aggregates for the end screen
    const _yearIdx = (t / TICKS_PER_YEAR) | 0;
    const _ys = this.yearStats[_yearIdx] || (this.yearStats[_yearIdx] = { served: 0, lost: 0, hours: 0 });
    _ys.served += totalServed;
    _ys.lost += totalLost;
    _ys.hours += 1;

    // Record per-winter-year max utilization for balance metrics (not capped)
    if (seasonOfTick(t) === 'winter' && demandTotal > 0) {
      const cap = this._capacityEstimate(t);
      if (cap > 0) {
        const util = demandTotal / cap;
        const yearIdx = (t / TICKS_PER_YEAR) | 0;
        const existing = this.winterUtil[yearIdx];
        if (!existing || util > existing) this.winterUtil[yearIdx] = util;
      }
    }

    // End of charter
    if (this.tick >= TOTAL_TICKS) {
      if (!this.result) {
        this.result = 'win';
        this.score += SCORE_CHARTER_BONUS;
      }
    }

    this._currentDemandTotal = demandTotal;
    this._currentServed = totalServed;
    this._currentLost = totalLost;
    return this.getState();
  }

  // ------------------------------------------------------------------
  _eventSeverityText(ev) {
    return EVENT_LABELS[ev.type] || ev.type;
  }

  _dateString(tick) {
    const year = Math.floor(tick / TICKS_PER_YEAR) + 1;
    const rem = tick % TICKS_PER_YEAR;
    const season = Math.floor(rem / TICKS_PER_SEASON);
    const day = Math.floor((rem % TICKS_PER_SEASON) / 24) + 1;
    const hour = tick % 24;
    return `Year ${year} · ${seasonLabel(season)} · day ${day} ${String(hour).padStart(2, '0')}:00`;
  }

  // ------------------------------------------------------------------
  // State inspection
  // ------------------------------------------------------------------
  getState() {
    return {
      tick: this.tick,
      year: yearOfTick(this.tick) + 1,
      season: seasonOfTick(this.tick),
      seasonIndex: seasonIndexOfTick(this.tick),
      date: this._dateString(this.tick),
      cash: Math.round(this.cash),
      approval: this.approval,
      retailPrice: this.retailPrice,
      fairPrice: this.fairPrice,
      importPrice: this.importPrice,
      exportPrice: this.exportPrice,
      gasPrice: this.gasPrice,
      coalPrice: this.coalPrice,
      lastYearIncome: this.lastYearIncome,
      creditLimit: this.creditLimit,
      lost: this.lost,
      result: this.result,
      score: this.score,
      plants: this.plants.map(p => ({
        id: p.id, type: p.type, size: p.size, nodeId: p.nodeId, status: p.status,
        output: p.output, ageYears: p.ageYears, winterised: p.winterised,
        buildTicksLeft: p.buildTicksLeft, storedMWh: p.storedMWh,
        refurbishTicksLeft: p.refurbishTicksLeft, breakdownsResetTicksLeft: p.breakdownsResetTicksLeft,
      })),
      lines: this.lines.map(l => ({ id: l.id, a: l.a, b: l.b, cap: l.cap, length: l.length, buried: l.buried, faultTicksLeft: l.faultTicksLeft })),
      interconnectorFlow: this.interconnectorFlow,
      coalStockpile: this.coalStockpile,
      conservationActive: this.conservationTicksLeft > 0,
      conservationCooldown: this.conservationCooldown,
      lastRepairsThisSeason: this.lastRepairsThisSeason,
      lastUpkeepThisSeason: this.lastUpkeepThisSeason,
      history: this.history.slice(-100),
      yearStats: this.yearStats.map(y => ({ ...y })),
      eventsLog: this.eventsLog.slice(-30),
      interruptibleFactories: { ...this.interruptibleFactories },
      currentDemand: this._currentDemandTotal,
      currentServed: this._currentServed,
      currentLost: this._currentLost,
      blackoutTicks: this.blackoutTicks,
      shortfallCause: this._shortfallCause(),
      cashBreakdown: this.cashBreakdown(),
      approvalBreakdown: this.approvalBreakdown(),
    };
  }

  outlook() {
    const forecasts = {};
    for (let s = 1; s <= 4; s++) {
      let demand = 0, served = 0, lost = 0;
      for (let d = 0; d < 24; d++) {
        // sample 24h ahead of current season progression
        const tick = this.tick + d * 6;
        const weather = this.forecastAt(tick);
        const consumers = this._consumers();
        let dsum = 0;
        for (const c of consumers) {
          dsum += demandFactor(tick, c, weather, this.retailPrice, this.fairPrice, 1, electrificationLevelFor(yearOfTick(tick)), false, this.seed);
        }
        const capacity = this._capacityEstimate(tick);
        demand += dsum;
        served += Math.min(dsum, capacity);
        lost += Math.max(0, dsum - capacity);
      }
      forecasts[`s${s}`] = { demand: demand / 24, served: served / 24, lost: lost / 24 };
    }
    return forecasts;
  }

  strip() {
    const forecast = 24;
    const history = this.history.slice(-(60 - forecast));
    const data = [];
    for (let i = 0; i < 60; i++) {
      if (i < 60 - forecast) {
        const h = history[i];
        data.push(h ? { tick: h.tick, demand: h.demand, served: h.served, lost: h.lost, season: h.season, hour: h.hour } : { tick: 0, demand: 0, served: 0, lost: 0 });
      } else {
        const tick = this.tick + (i - (60 - forecast));
        const weather = this.forecastAt(tick);
        const consumers = this._consumers();
        let d = 0;
        for (const c of consumers) d += demandFactor(tick, c, weather, this.retailPrice, this.fairPrice, 1, electrificationLevelFor(yearOfTick(tick)), false, this.seed);
        const capacity = this._capacityEstimate(tick);
        const served = Math.min(d, capacity);
        const lost = Math.max(0, d - served);
        data.push({ tick, demand: d, served, lost, forecast: true, season: seasonOfTick(tick), hour: tick % 24 });
      }
    }
    return data;
  }

  _capacityEstimate(tick) {
    const weather = this._weatherAt(tick);
    let cap = 0;
    for (const plant of this.plants) {
      if (plant.status !== 'online') continue;
      cap += this._capacityForPlant(plant, weather, { heatWaveActive: false, eclipseActive: false, floodActive: false, hydroFlow: 1.0 }, tick);
    }
    return cap + INTERCONNECTOR_CAPACITY;
  }

  // ------------------------------------------------------------------
  // Save / load
  // ------------------------------------------------------------------
  save() {
    return {
      version: 1,
      seed: this.seed,
      mode: this.mode,
      tick: this.tick,
      cash: this.cash,
      approval: this.approval,
      retailPrice: this.retailPrice,
      fairPrice: this.fairPrice,
      gasPrice: this.gasPrice,
      coalPrice: this.coalPrice,
      importPrice: this.importPrice,
      exportPrice: this.exportPrice,
      lastYearIncome: this.lastYearIncome,
      creditLimit: this.creditLimit,
      _yearIncome: this._yearIncome,
      _seasonIncome: this._seasonIncome,
      _seasonDemand: this._seasonDemand,
      _seasonServed: this._seasonServed,
      _seasonLost: this._seasonLost,
      _seasonRepairs: this._seasonRepairs,
      _bankruptSeasonsAbove: this._bankruptSeasonsAbove,
      _yearIndex: this._yearIndex,
      _seasonIndex: this._seasonIndex,
      lost: this.lost,
      result: this.result,
      score: this.score,
      coalStockpile: this.coalStockpile,
      conservationTicksLeft: this.conservationTicksLeft,
      conservationCooldown: this.conservationCooldown,
      interconnectorFlow: this.interconnectorFlow,
      plants: this.plants.map(p => ({ ...p })),
      lines: this.lines.map(l => ({ ...l })),
      storage: JSON.parse(JSON.stringify(this.storage)),
      rng: this.rng.getState(),
      eventsLog: this.eventsLog.slice(-50),
      events: this.events.map(ev => ({ ...ev })),
      baseWeather: this.baseWeather,
      interruptibleFactories: { ...this.interruptibleFactories },
      history: this.history.slice(-100),
      _builtGasThisYear: this._builtGasThisYear,
      _builtWind: this._builtWind,
      _builtSolar: this._builtSolar,
      _builtBattery: this._builtBattery,
      _builtHydro2: this._builtHydro2,
      _builtPumped: this._builtPumped,
      _builtCoal2: this._builtCoal2,
      _builtNuclear: this._builtNuclear,
      _builtGas2: this._builtGas2,
      _builtHydro: this._builtHydro,
      _builtMine: this._builtMine,
      _builtLines: this._builtLines,
      _builtGas3: this._builtGas3,
      _coalRefurbished: this._coalRefurbished,
      cashLedger: this.cashLedger.slice(-200),
      _approvalDelta: { ...this._approvalDelta },
    };
  }

  static load(obj) {
    if (!obj || obj.version !== 1) return null;
    const game = new Game({ seed: obj.seed, mode: obj.mode });
    game._restore(obj);
    return game;
  }

  _restore(obj) {
    this.tick = obj.tick;
    this.cash = obj.cash;
    this.approval = obj.approval;
    this.retailPrice = obj.retailPrice;
    this.fairPrice = obj.fairPrice;
    this.gasPrice = obj.gasPrice;
    this.coalPrice = obj.coalPrice;
    this.importPrice = obj.importPrice;
    this.exportPrice = obj.exportPrice;
    this.lastYearIncome = obj.lastYearIncome;
    this.creditLimit = obj.creditLimit;
    this._yearIncome = obj._yearIncome || 0;
    this._seasonIncome = obj._seasonIncome || 0;
    this._seasonDemand = obj._seasonDemand || 0;
    this._seasonServed = obj._seasonServed || 0;
    this._seasonLost = obj._seasonLost || 0;
    this._seasonRepairs = obj._seasonRepairs || 0;
    this._bankruptSeasonsAbove = obj._bankruptSeasonsAbove || 0;
    this._yearIndex = obj._yearIndex || 0;
    this._seasonIndex = obj._seasonIndex || 0;
    this.lost = obj.lost;
    this.result = obj.result;
    this.score = obj.score || 0;
    this.coalStockpile = obj.coalStockpile ?? 4.0;
    this.conservationTicksLeft = obj.conservationTicksLeft || 0;
    this.conservationCooldown = obj.conservationCooldown || 0;
    this.interconnectorFlow = obj.interconnectorFlow || 0;
    this.events = obj.events || this.events;
    this.baseWeather = obj.baseWeather || this.baseWeather;
    this.eventsLog = obj.eventsLog || [];
    this.interruptibleFactories = obj.interruptibleFactories || {};
    this.plants = (obj.plants || []).map(p => ({ ...p }));
    this.lines = (obj.lines || []).map(l => ({ ...l }));
    this.storage = obj.storage || {};
    this.rng.loadState(obj.rng || {});
    this.history = obj.history || [];
    this._builtGasThisYear = obj._builtGasThisYear;
    this._builtWind = obj._builtWind;
    this._builtSolar = obj._builtSolar;
    this._builtBattery = obj._builtBattery;
    this._builtHydro2 = obj._builtHydro2;
    this._builtPumped = obj._builtPumped;
    this._builtCoal2 = obj._builtCoal2;
    this._builtNuclear = obj._builtNuclear;
    this._builtGas2 = obj._builtGas2;
    this._builtHydro = obj._builtHydro;
    this._builtMine = obj._builtMine;
    this._builtLines = obj._builtLines;
    this._builtGas3 = obj._builtGas3;
    this._coalRefurbished = obj._coalRefurbished;
    this.cashLedger = (obj.cashLedger || []).slice(-200);
    this._approvalDelta = obj._approvalDelta || { cleanSeason: 0, lostLoad: 0, price: 0, blackout: 0 };
    // Ensure storage entries exist
    for (const plant of this.plants) {
      if ((plant.type === 'hydro' || plant.type === 'battery' || plant.type === 'pumped') && !this.storage[plant.id]) {
        this.storage[plant.id] = { level: plant.type === 'hydro' ? RESERVOIR_CAPACITY * 0.6 : 0, cap: plant.type === 'hydro' ? RESERVOIR_CAPACITY : storageCapacity(plant), riverFlow: 0 };
      }
    }
  }

  // ------------------------------------------------------------------
  // Strategy helpers for scripted play
  // ------------------------------------------------------------------
  act(action = 'accept') {
    if (this.result || this.lost) return false;
    if (action === 'doNothing') return true;
    if (action === 'gasOnly') return this._actGasOnly();
    if (action === 'windSolarBattery') return this._actWindSolarBattery();
    if (action === 'buildEverything') return this._actBuildEverything();
    if (action === 'neverRaisePrice') return this._actNeverRaisePrice();
    if (action === 'sensibleMixed') return this._actSensibleMixed();
    if (action === 'nuclearLed') return this._actNuclearLed();
    if (action === 'hydroStorage') return this._actHydroStorage();
    if (action === 'mixedThermalRenewable') return this._actMixedThermalRenewable();
    return this._actAccept();
  }

  _actAccept() { return true; }

  _actGasOnly() {
    if (!this._builtGasThisYear && this.cash > 2_000_000) {
      this._builtGasThisYear = true;
      this.addPlant('gas', 'gas');
    }
    if (this.retailPrice > 60) this.setPrice(60);
    return true;
  }

  _actWindSolarBattery() {
    if (!this._builtWind) {
      this._builtWind = true;
      this.addPlant('wind', 'ridge');
      this.addPlant('wind', 'coast');
    }
    if (!this._builtSolar) {
      this._builtSolar = true;
      this.addPlant('solar', 'plain');
    }
    if (!this._builtBattery) {
      this._builtBattery = true;
      this.addPlant('battery', 'plain');
    }
    if (this.retailPrice < this.fairPrice - 5) this.setPrice(this.fairPrice - 5);
    return true;
  }

  _actBuildEverything() {
    // Naive builder: one new plant every season, cycling through every type,
    // never saving or refurbishing. Design target: runs out of credit before year 8.
    this._buildEverythingSeason = this._buildEverythingSeason || 0;
    if (this._buildEverythingSeason === this.tick) return true;
    this._buildEverythingSeason = this.tick;
    const cycle = [
      ['coal', 'coal'], ['gas', 'gas'], ['nuclear', 'gas'], ['hydro', 'hydro'],
      ['wind', 'ridge'], ['solar', 'plain'], ['battery', 'plain'], ['pumped', 'hydro'],
    ];
    const idx = (this.tick / TICKS_PER_SEASON | 0) % cycle.length;
    const [type, nodeId] = cycle[idx];
    this.addPlant(type, nodeId);
    return true;
  }

  _actNeverRaisePrice() {
    if (this.retailPrice > 50) this.setPrice(50);
    return true;
  }

  _actSensibleMixed() {
    // Sensible mixed plan: keep margin over peak, diversify, hedge fuel.
    // Keep a margin over the forecast peak — build a winter-capable plant if
    // the worst-case capacity one season ahead is short of it.
    this._marginCheck();
    // Diversify: keep a fixed mix of gas, solar, wind, battery, hydro, nuclear.
    // Build at most 1 plant per season (every 144 ticks) to keep cash healthy.
    let gasPlants = this.plants.filter(p => p.type === 'gas' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (gasPlants < 8 && this.cash >= PLANT_TYPES.gas.cost + 500_000) {
      if (!this.addPlant('gas', 'gas')) break;
      gasPlants++;
    }
    let solarCount = this.plants.filter(p => p.type === 'solar' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (solarCount < 2 && this.cash >= PLANT_TYPES.solar.cost + 500_000) {
      if (!this.addPlant('solar', 'plain')) break;
      solarCount++;
    }
    let windPlants = this.plants.filter(p => p.type === 'wind' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (windPlants < 4 && this.cash >= PLANT_TYPES.wind.cost + 500_000) {
      // Try ridge first, then coast — both are wind-friendly sites
      let built = false;
      if (this.plants.filter(p => p.type === 'wind' && p.nodeId === 'ridge' && p.status !== 'mothballed' && p.status !== 'dead').length < 2) {
        if (this.addPlant('wind', 'ridge')) built = true;
      }
      if (!built && this.plants.filter(p => p.type === 'wind' && p.nodeId === 'coast' && p.status !== 'mothballed' && p.status !== 'dead').length < 2) {
        if (this.addPlant('wind', 'coast')) built = true;
      }
      if (!built) break;
      windPlants++;
    }
    let batteryPlants = this.plants.filter(p => p.type === 'battery' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (batteryPlants < 2 && this.cash >= PLANT_TYPES.battery.cost + 500_000 && solarCount >= 2) {
      if (!this.addPlant('battery', 'plain')) break;
      batteryPlants++;
    }
    let hydroPlants = this.plants.filter(p => p.type === 'hydro' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (hydroPlants < 2 && this.cash >= PLANT_TYPES.hydro.cost + 2_000_000) {
      if (!this.addPlant('hydro', 'hydro')) break;
      hydroPlants++;
    }
    // Nuclear at coast: build once cash allows, reserve for the heavy-load years
    if (!this._builtNuclear && this.cash >= PLANT_TYPES.nuclear.cost + 2_000_000) {
      if (this.addPlant('nuclear', 'coast')) this._builtNuclear = true;
    }
    // Refurbish coal when it's getting old (age >= 22) so it stays productive past year 10
    const coalActive = this.plants.find(p => p.type === 'coal' && (p.status === 'online' || p.status === 'offline' || p.status === 'maintenance') && p.refurbishTicksLeft <= 0);
    if (coalActive && coalActive.ageYears >= 18 && this.cash >= PLANT_TYPES.coal.cost * 0.4) {
      if (this.refurbishPlant(coalActive.id)) this._coalRefurbished = true;
    }
    // Second routes when affordable (allows wind/solar to serve towns)
    if (!this._builtRidgeLine && this.cash >= Math.round(distance('ridge', 'millbrook')) * LINE_COST_PER_KM && this.tick > 1000) {
      if (this.addLine('ridge', 'millbrook', 120, Math.round(distance('ridge', 'millbrook')))) this._builtRidgeLine = true;
    }
    if (!this._builtPlainLine && this.cash >= Math.round(distance('plain', 'stonefield')) * LINE_COST_PER_KM) {
      if (this.addLine('plain', 'stonefield', 110, Math.round(distance('plain', 'stonefield')))) this._builtPlainLine = true;
    }
    if (!this._builtRidgeLine2 && this.cash >= Math.round(distance('ridge', 'riverford')) * LINE_COST_PER_KM) {
      if (this.addLine('ridge', 'riverford', 100, Math.round(distance('ridge', 'riverford')))) this._builtRidgeLine2 = true;
    }
    // Coast line: connects coast wind to Riverford (coast is at right edge, riverford in middle-bottom)
    if (!this._builtCoastLine && this.cash >= Math.round(distance('coast', 'stonefield')) * LINE_COST_PER_KM) {
      if (this.addLine('coast', 'stonefield', 100, Math.round(distance('coast', 'stonefield')))) this._builtCoastLine = true;
    }
    if (!this._builtCoastCannery && this.cash >= Math.round(distance('coast', 'cannery')) * LINE_COST_PER_KM) {
      if (this.addLine('coast', 'cannery', 100, Math.round(distance('coast', 'cannery')))) this._builtCoastCannery = true;
    }
    if (!this._builtPlainRiverford && this.cash >= Math.round(distance('plain', 'riverford')) * LINE_COST_PER_KM) {
      if (this.addLine('plain', 'riverford', 100, Math.round(distance('plain', 'riverford')))) this._builtPlainRiverford = true;
    }
    if (!this._builtCoalGas && this.cash >= Math.round(distance('coal', 'gas')) * LINE_COST_PER_KM) {
      if (this.addLine('coal', 'gas', 100, Math.round(distance('coal', 'gas')))) this._builtCoalGas = true;
    }
    // Set price slightly below fair to earn approval back (and keep below fair)
    this.setPrice(Math.max(20, this.fairPrice - 2));
    return true;
  }
  // Nuclear-led plan: nuclear as the heavy-load backbone, a coal backbone kept
  // refurbished, gas only as a bridge, coast lines so nuclear reaches towns.
  _actNuclearLed() {
    // Sensible discipline, nuclear-led theme: heavy thermal backbone with
    // nuclear at the coast (built ASAP), a few renewables only to hold winter.
    this._marginCheck(['coal', 'gas', 'hydro', 'wind', 'solar']);
    if (!this._builtNuclear && this.cash >= PLANT_TYPES.nuclear.cost + 500_000) {
      if (this.addPlant('nuclear', 'coast')) this._builtNuclear = true;
    }
    if (!this._builtNuclear2 && this._builtNuclear && this.cash >= PLANT_TYPES.nuclear.cost + 500_000) {
      if (this.addPlant('nuclear', 'coast')) this._builtNuclear2 = true;
    }
    if (this._builtNuclear && !this._builtCoastLine && this.cash >= Math.round(distance('coast', 'stonefield')) * LINE_COST_PER_KM) {
      if (this.addLine('coast', 'stonefield', 120, Math.round(distance('coast', 'stonefield')))) this._builtCoastLine = true;
    }
    if (this._builtNuclear && !this._builtCoastCannery && this.cash >= Math.round(distance('coast', 'cannery')) * LINE_COST_PER_KM) {
      if (this.addLine('coast', 'cannery', 120, Math.round(distance('coast', 'cannery')))) this._builtCoastCannery = true;
    }
    let gas = this.plants.filter(p => p.type === 'gas' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (gas < 5 && this.cash >= PLANT_TYPES.gas.cost + 300_000) {
      if (!this.addPlant('gas', 'gas')) break;
      gas++;
    }
    let windPlants = this.plants.filter(p => p.type === 'wind' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (windPlants < 2 && this.cash >= PLANT_TYPES.wind.cost + 500_000) {
      if (this.plants.filter(p => p.type === 'wind' && p.nodeId === 'ridge' && p.status !== 'mothballed' && p.status !== 'dead').length < 2) {
        if (this.addPlant('wind', 'ridge')) windPlants++;
      } else if (this.addPlant('wind', 'coast')) windPlants++;
      else break;
    }
    if (!this._builtPlainLine && this.cash >= Math.round(distance('plain', 'stonefield')) * LINE_COST_PER_KM) {
      if (this.addLine('plain', 'stonefield', 110, Math.round(distance('plain', 'stonefield')))) this._builtPlainLine = true;
    }
    if (!this._builtPlainRiverford && this.cash >= Math.round(distance('plain', 'riverford')) * LINE_COST_PER_KM) {
      if (this.addLine('plain', 'riverford', 100, Math.round(distance('plain', 'riverford')))) this._builtPlainRiverford = true;
    }
    if (!this._builtRidgeLine && this.cash >= Math.round(distance('ridge', 'millbrook')) * LINE_COST_PER_KM && this.tick > 1000) {
      if (this.addLine('ridge', 'millbrook', 120, Math.round(distance('ridge', 'millbrook')))) this._builtRidgeLine = true;
    }
    if (!this._builtRidgeLine2 && this.cash >= Math.round(distance('ridge', 'riverford')) * LINE_COST_PER_KM) {
      if (this.addLine('ridge', 'riverford', 100, Math.round(distance('ridge', 'riverford')))) this._builtRidgeLine2 = true;
    }
    const coalActive = this.plants.find(p => p.type === 'coal' && (p.status === 'online' || p.status === 'offline' || p.status === 'maintenance') && p.refurbishTicksLeft <= 0);
    if (coalActive && coalActive.ageYears >= 18 && this.cash >= PLANT_TYPES.coal.cost * 0.4) {
      if (this.refurbishPlant(coalActive.id)) this._coalRefurbished = true;
    }
    if (!this._builtCoal2 && this.cash >= PLANT_TYPES.coal.cost + 1_000_000 && this.tick > 2000) {
      if (this.addPlant('coal', 'coal')) this._builtCoal2 = true;
    }
    if (!this._builtCoalGas && this.cash >= Math.round(distance('coal', 'gas')) * LINE_COST_PER_KM) {
      if (this.addLine('coal', 'gas', 100, Math.round(distance('coal', 'gas')))) this._builtCoalGas = true;
    }
    this.setPrice(Math.max(20, this.fairPrice - 1));
    return true;
  }

  // Hydro-and-storage-led plan: hydro backbone + pumped storage charged by
  // plain solar, moderate ridge wind, a gas backbone for winters, and the
  // lines carrying that energy to towns.
  _actHydroStorage() {
    // Hydro/storage-led theme: hydro backbone + pumped storage on the plain,
    // Plain solar, batteries at the plain, moderate ridge wind, a gas/coal
    // winter backstop, and the lines carrying that energy to towns.
    this._marginCheck(['coal', 'gas', 'hydro', 'pumped', 'solar']);
    let hydroPlants = this.plants.filter(p => p.type === 'hydro' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (hydroPlants < 2 && this.cash >= PLANT_TYPES.hydro.cost + 2_000_000 && this.tick > 1000) {
      if (!this.addPlant('hydro', 'hydro')) break;
      hydroPlants++;
    }
    if (!this._builtPumped && this.cash >= PLANT_TYPES.pumped.cost + 1_000_000 && this.tick > 1000) {
      if (this.addPlant('pumped', 'plain')) this._builtPumped = true;
    }
    let solarCount = this.plants.filter(p => p.type === 'solar' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (solarCount < 3 && this.cash >= PLANT_TYPES.solar.cost + 500_000) {
      if (!this.addPlant('solar', 'plain')) break;
      solarCount++;
    }
    let gas = this.plants.filter(p => p.type === 'gas' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (gas < 4 && this.cash >= PLANT_TYPES.gas.cost + 300_000) {
      if (!this.addPlant('gas', 'gas')) break;
      gas++;
    }
    const coalActive = this.plants.find(p => p.type === 'coal' && (p.status === 'online' || p.status === 'offline' || p.status === 'maintenance') && p.refurbishTicksLeft <= 0);
    if (coalActive && coalActive.ageYears >= 10 && this.cash >= PLANT_TYPES.coal.cost * 0.4) {
      if (this.refurbishPlant(coalActive.id)) this._coalRefurbished = true;
    }
    if (!this._builtCoal2 && this.cash >= PLANT_TYPES.coal.cost + 500_000) {
      if (this.addPlant('coal', 'coal')) this._builtCoal2 = true;
    }
    let batteryPlants = this.plants.filter(p => p.type === 'battery' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (batteryPlants < 2 && this.cash >= PLANT_TYPES.battery.cost + 500_000 && solarCount >= 2) {
      if (!this.addPlant('battery', 'plain')) break;
      batteryPlants++;
    }
    // Moderate ridge wind for winter capacity (wind derates in cold snaps but
    // still contributes vs solar/hydro).
    let windPlants = this.plants.filter(p => p.type === 'wind' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (windPlants < 2 && this.cash >= PLANT_TYPES.wind.cost + 500_000) {
      if (!this.addPlant('wind', 'ridge')) break;
      windPlants++;
    }
    if (!this._builtRidgeLine && this.cash >= Math.round(distance('ridge', 'millbrook')) * LINE_COST_PER_KM) {
      if (this.addLine('ridge', 'millbrook', 120, Math.round(distance('ridge', 'millbrook')))) this._builtRidgeLine = true;
    }
    if (!this._builtPlainLine && this.cash >= Math.round(distance('plain', 'stonefield')) * LINE_COST_PER_KM) {
      if (this.addLine('plain', 'stonefield', 110, Math.round(distance('plain', 'stonefield')))) this._builtPlainLine = true;
    }
    if (!this._builtPlainRiverford && this.cash >= Math.round(distance('plain', 'riverford')) * LINE_COST_PER_KM) {
      if (this.addLine('plain', 'riverford', 100, Math.round(distance('plain', 'riverford')))) this._builtPlainRiverford = true;
    }
    if (!this._builtCoalGas && this.cash >= Math.round(distance('coal', 'gas')) * LINE_COST_PER_KM) {
      if (this.addLine('coal', 'gas', 100, Math.round(distance('coal', 'gas')))) this._builtCoalGas = true;
    }
    this.setPrice(Math.max(20, this.fairPrice - 2));
    return true;
  }

  // Mixed thermal-and-renewable plan: coal/gas backbone plus ridge wind, plain
  // solar, batteries, and modest pumped, no nuclear. Refurbish coal.
  _actMixedThermalRenewable() {
    this._marginCheck();
    let gas = this.plants.filter(p => p.type === 'gas' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (gas < 4 && this.cash >= PLANT_TYPES.gas.cost + 500_000) {
      if (!this.addPlant('gas', 'gas')) break;
      gas++;
    }
    let windPlants = this.plants.filter(p => p.type === 'wind' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (windPlants < 4 && this.cash >= PLANT_TYPES.wind.cost + 500_000) {
      if (this.plants.filter(p => p.type === 'wind' && p.nodeId === 'ridge' && p.status !== 'mothballed' && p.status !== 'dead').length < 2) {
        if (this.addPlant('wind', 'ridge')) windPlants++;
      } else if (this.addPlant('wind', 'coast')) windPlants++;
      else break;
    }
    let solarCount = this.plants.filter(p => p.type === 'solar' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (solarCount < 4 && this.cash >= PLANT_TYPES.solar.cost + 500_000) {
      if (!this.addPlant('solar', 'plain')) break;
      solarCount++;
    }
    let batteryPlants = this.plants.filter(p => p.type === 'battery' && p.status !== 'mothballed' && p.status !== 'dead').length;
    while (batteryPlants < 3 && this.cash >= PLANT_TYPES.battery.cost + 500_000 && solarCount >= 2) {
      if (!this.addPlant('battery', 'plain')) break;
      batteryPlants++;
    }
    const coalActive = this.plants.find(p => p.type === 'coal' && (p.status === 'online' || p.status === 'offline' || p.status === 'maintenance') && p.refurbishTicksLeft <= 0);
    if (coalActive && coalActive.ageYears >= 22 && this.cash >= PLANT_TYPES.coal.cost * 0.4) {
      this.refurbishPlant(coalActive.id);
    }
    if (!this._builtCoal2 && this.cash >= PLANT_TYPES.coal.cost + 500_000 && this.tick > 2000) {
      if (this.addPlant('coal', 'coal')) this._builtCoal2 = true;
    }
    if (!this._builtPlainLine && this.cash >= Math.round(distance('plain', 'stonefield')) * LINE_COST_PER_KM) {
      if (this.addLine('plain', 'stonefield', 110, Math.round(distance('plain', 'stonefield')))) this._builtPlainLine = true;
    }
    if (!this._builtPlainRiverford && this.cash >= Math.round(distance('plain', 'riverford')) * LINE_COST_PER_KM) {
      if (this.addLine('plain', 'riverford', 100, Math.round(distance('plain', 'riverford')))) this._builtPlainRiverford = true;
    }
    if (!this._builtRidgeLine && this.cash >= Math.round(distance('ridge', 'millbrook')) * LINE_COST_PER_KM) {
      if (this.addLine('ridge', 'millbrook', 120, Math.round(distance('ridge', 'millbrook')))) this._builtRidgeLine = true;
    }
    if (!this._builtRidgeLine2 && this.cash >= Math.round(distance('ridge', 'riverford')) * LINE_COST_PER_KM) {
      if (this.addLine('ridge', 'riverford', 100, Math.round(distance('ridge', 'riverford')))) this._builtRidgeLine2 = true;
    }
    if (!this._builtCoastLine && this.cash >= Math.round(distance('coast', 'stonefield')) * LINE_COST_PER_KM) {
      if (this.addLine('coast', 'stonefield', 100, Math.round(distance('coast', 'stonefield')))) this._builtCoastLine = true;
    }
    this.setPrice(Math.max(20, this.fairPrice - 2));
    // Winterise online thermal plants so they are not tripped by winter
    // cold snaps (untreated plants may trip). Cheap and pays off in cold years.
    for (const p of this.plants) {
      if (!p.winterised && (p.type === 'coal' || p.type === 'gas' || p.type === 'nuclear') && p.status === 'online' && this.cash >= WINTERISE_COST) {
        this.winterisePlant(p.id);
      }
    }
    return true;
  }

  // Shared forecast-margin discipline: at most one extra plant per season when
  // worst-case capacity one season ahead is short of the forecast peak.
  // `themes` optionally restricts the plant types the margin build may pick.
  _marginCheck(themes) {
    const marginSeason = Math.floor(this.tick / TICKS_PER_SEASON);
    if (this._marginSeason === marginSeason) return;
    this._marginSeason = marginSeason;
    const worstCap = this._worstCapacityOver(144);
    const peakDemand = this._forecastPeakDemand(144);
    if (peakDemand > 0 && worstCap < peakDemand * 1.08) {
      // Build one winter-capable plant per season.
      const gap = peakDemand * 1.08 - worstCap;
      this._buildCheapestCovering(gap, themes);
    }
  }

  // Worst-case available capacity over the next `hours` ticks under forecast
  // weather (deterministic for a given seed).
  _worstCapacityOver(hours) {
    let min = Infinity;
    for (let d = 0; d <= hours; d++) {
      const tick = this.tick + d;
      const weather = this.forecastAt(tick);
      let cap = 0;
      for (const plant of this.plants) {
        if (plant.status !== 'online') continue;
        cap += this._capacityForPlant(plant, weather, { heatWaveActive: false, eclipseActive: false, floodActive: false, hydroFlow: 1.0 }, tick);
      }
      if (cap < min) min = cap;
    }
    return min + INTERCONNECTOR_CAPACITY;
  }

  // Forecast peak demand over the next `hours` ticks (no events applied).
  _forecastPeakDemand(hours) {
    let peak = 0;
    for (let d = 0; d < hours; d++) {
      const tick = this.tick + d;
      const weather = this.forecastAt(tick);
      let dsum = 0;
      for (const c of this._consumers()) {
        dsum += demandFactor(tick, c, weather, this.retailPrice, this.fairPrice, 1, electrificationLevelFor(yearOfTick(tick)), false, this.seed);
      }
      if (dsum > peak) peak = dsum;
    }
    return peak;
  }

  // Build the plant whose size roughly covers the capacity gap.
  // Preference: winter-proof thermal backbones first (wind/solar collapse in
  // winter), then storage and renewables.
  _buildCheapestCovering(gap, themes) {
    const candidates = [
      ['nuclear', 'coast'], ['coal', 'coal'], ['gas', 'gas'], ['hydro', 'hydro'],
      ['battery', 'plain'], ['pumped', 'hydro'], ['wind', 'ridge'], ['solar', 'plain'],
    ].filter(([type]) => !themes || themes.includes(type));
    for (const [type, nodeId] of candidates) {
      const def = PLANT_TYPES[type];
      if (this.cash < def.cost + 300_000) continue;
      if (this.addPlant(type, nodeId)) return true;
    }
    return false;
  }

}

export const TICKS_PER_YEAR_END = TICKS_PER_YEAR * YEARS_PER_CHARTER;
