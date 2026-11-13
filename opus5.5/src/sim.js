// Pure game simulation. No DOM access, so it runs in the browser and in Node (balance bots).
// All state is plain JSON so saving is just JSON.stringify.
import {
  GRID_W, GRID_H, DAYS_PER_SEASON, DAYS_PER_YEAR, SEASONS, PRICE_PER_MWH, START_MONEY, START_HAPPINESS,
  DEBT_LIMIT, MW_PER_TOWN_SIZE, IMPORT_MW_FRACTION, IMPORT_PRICE, DAILY, SEASON_DEMAND, SUN, SEASON_CLOUD,
  SEASON_WIND, HYDRO_FLOW, TERRAIN, FOREST_CLEAR_HAPPINESS, PLANTS, WEATHERPROOF_COST, WEATHERPROOF_DAMAGE,
  REPAIR_COST, DEMOLISH_REFUND, OFF_UPKEEP, DIFFICULTY, EVENTS, SOURCE_ORDER,
} from './config.js';

export const SAVE_VERSION = 1;
const HISTORY_LEN = 96;
const LOG_LEN = 80;
const TOWN_NAMES = ['Puddleby', 'Mossbrook', 'Honeyhill', 'Teacup Hollow', 'Bramblewick', 'Fernwhistle', 'Pebbleton',
  'Clover Cove', 'Dewdrop', 'Marmalade Bay', 'Biscuit Knoll', 'Willowmere', 'Sprout Corner', 'Pinecone Point',
  'Butterburn', 'Lumen Lea', 'Puffin Rest', 'Toffee Town', 'Snugbury', 'Acorn End'];

// ---------- random ----------
export function rand(s) { // mulberry32, state kept in s.seed so saves resume identically
  let t = (s.seed = (s.seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rr = (s, a, b) => a + (b - a) * rand(s);
const ri = (s, a, b) => Math.floor(rr(s, a, b + 1));
const pick = (s, arr) => arr[Math.floor(rand(s) * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- time ----------
export function timeOf(hour) {
  const day = Math.floor(hour / 24);
  const year = Math.floor(day / DAYS_PER_YEAR);
  const doy = day % DAYS_PER_YEAR;
  const season = Math.floor(doy / DAYS_PER_SEASON);
  return { hour, hod: hour % 24, day, year, doy, season, dos: doy % DAYS_PER_SEASON, seasonName: SEASONS[season] };
}
export const yearOf = (s) => timeOf(s.hour).year;
export const inflation = (s) => DIFFICULTY.inflation(yearOf(s));

// ---------- map ----------
export const idx = (x, y) => y * GRID_W + x;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < GRID_W && y < GRID_H;
export function tileAt(s, x, y) { return inBounds(x, y) ? s.map[idx(x, y)] : null; }
function neighbors8(x, y) {
  const out = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && inBounds(x + dx, y + dy)) out.push([x + dx, y + dy]);
  return out;
}
function neighbors4(x, y) {
  return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].filter(([a, b]) => inBounds(a, b));
}

function generateMap(s) {
  const map = [];
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) map.push({ t: 'grass', coast: false, riverside: false });
  // sea along the right edge with a wobbly coastline
  for (let y = 0; y < GRID_H; y++) {
    const edge = GRID_W - 2 - (rand(s) < 0.45 ? 1 : 0) + (y === 0 || y === GRID_H - 1 ? 0 : 0);
    for (let x = edge; x < GRID_W; x++) map[idx(x, y)].t = 'sea';
  }
  // river: from the top, wiggling down, then turning east to the sea
  let rx = ri(s, 3, 6), ry = 0;
  const turnRow = ri(s, 5, 7);
  while (ry <= turnRow) {
    map[idx(rx, ry)].t = 'river';
    if (ry < turnRow && rand(s) < 0.35) { const nx = clamp(rx + (rand(s) < 0.5 ? -1 : 1), 2, 7); map[idx(nx, ry)].t = 'river'; rx = nx; }
    ry++;
  }
  ry = turnRow;
  while (inBounds(rx, ry) && map[idx(rx, ry)].t !== 'sea') {
    map[idx(rx, ry)].t = 'river';
    if (rand(s) < 0.25) { const ny = clamp(ry + (rand(s) < 0.5 ? -1 : 1), 3, GRID_H - 2); if (map[idx(rx, ny)].t !== 'sea') map[idx(rx, ny)].t = 'river'; ry = ny; }
    rx++;
  }
  const blob = (type, cx, cy, r) => {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (!inBounds(x, y)) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r + 0.3 && rand(s) < 1.1 - d / (r + 1) && map[idx(x, y)].t === 'grass') map[idx(x, y)].t = type;
    }
  };
  for (let i = 0; i < 3; i++) blob('hill', ri(s, 0, GRID_W - 4), ri(s, 0, GRID_H - 1), ri(s, 1, 2));
  for (let i = 0; i < 4; i++) blob('forest', ri(s, 0, GRID_W - 4), ri(s, 0, GRID_H - 1), ri(s, 1, 2));
  // flags
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
    const t = map[idx(x, y)];
    if (t.t === 'sea' || t.t === 'river') continue;
    t.coast = neighbors8(x, y).some(([a, b]) => map[idx(a, b)].t === 'sea');
    t.riverside = neighbors4(x, y).some(([a, b]) => map[idx(a, b)].t === 'river');
  }
  return map;
}

function freeTile(s, x, y) {
  const t = tileAt(s, x, y);
  return t && (t.t === 'grass' || t.t === 'hill') && !s.plants.some((p) => p.x === x && p.y === y) && !s.towns.some((w) => w.x === x && w.y === y);
}

function placeTown(s, size, nearExisting) {
  const cands = [];
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
    if (!freeTile(s, x, y) || tileAt(s, x, y).t !== 'grass') continue;
    const dists = s.towns.map((w) => Math.max(Math.abs(w.x - x), Math.abs(w.y - y)));
    const minD = dists.length ? Math.min(...dists) : 99;
    if (minD < 3) continue;
    if (nearExisting && minD > 6) continue;
    if (s.plants.some((p) => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= 0)) continue;
    cands.push([x, y]);
  }
  if (!cands.length) return null;
  const [x, y] = pick(s, cands);
  const used = new Set(s.towns.map((w) => w.name));
  const name = TOWN_NAMES.find((n) => !used.has(n)) || `Village ${s.towns.length + 1}`;
  const town = { id: s.nextId++, name, x, y, size, founded: s.hour };
  s.towns.push(town);
  return town;
}

// ---------- new game ----------
export function newGame(seed = (Math.random() * 2 ** 31) | 0) {
  const s = {
    version: SAVE_VERSION, seed: seed | 0, startSeed: seed | 0, hour: 6, money: START_MONEY, happiness: START_HAPPINESS,
    map: [], towns: [], plants: [], nextId: 1,
    weather: { cloud: 0.35, wind: 0.6 }, gasIndex: 1, demandNoise: 1,
    events: { scheduled: [], active: [], nextDay: 6 },
    pendingDecision: null, history: [], log: [],
    stats: { delivered: 0, shortMWh: 0, blackoutHours: 0, days: 0, disasters: 0, built: 0, peak: 0, wasted: 0 },
    flags: { importOn: false, warnedDebt: false, smokeTipShown: false },
    last: null, gameOver: null,
  };
  s.map = generateMap(s);
  const a = placeTown(s, 1.6, false);
  placeTown(s, 1.7, true) || placeTown(s, 1.6, false);
  // a starter coal plant next to (but not touching) the first town
  const spots = [];
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
    const d = Math.max(Math.abs(a.x - x), Math.abs(a.y - y));
    if (d === 2 && freeTile(s, x, y)) spots.push([x, y]);
  }
  const [cx, cy] = spots.length ? pick(s, spots) : findAnyFree(s);
  s.plants.push(makePlant(s, 'coal', cx, cy, 'on'));
  s.plants[0].out = 30;
  addLog(s, `Welcome to the valley! ${s.towns.map((t) => t.name).join(' and ')} are counting on you.`, 'good');
  // run one silent hour so the UI has numbers to show
  simulateHour(s);
  s.hour++;
  return s;
}
function findAnyFree(s) {
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) if (freeTile(s, x, y)) return [x, y];
  return [0, 0];
}
function makePlant(s, type, x, y, status = 'building') {
  const def = PLANTS[type];
  return {
    id: s.nextId++, type, x, y, level: 1, status, progress: status === 'building' ? 0 : 1, health: 100, out: 0, wp: false,
    charge: type === 'battery' ? def.energy * 0.3 : 0,
    reservoir: type === 'hydro' ? def.cap * 20 : 0,
    until: 0, scramUntil: 0, built: s.hour,
  };
}

export function addLog(s, text, kind = 'info') {
  s.log.push({ hour: s.hour, text, kind });
  if (s.log.length > LOG_LEN) s.log.shift();
}

// ---------- demand ----------
export function seasonalMult(doyFloat) {
  const pos = (doyFloat - DAYS_PER_SEASON / 2) / DAYS_PER_SEASON;
  const i = Math.floor(pos), f = pos - i;
  const a = SEASON_DEMAND[((i % 4) + 4) % 4], b = SEASON_DEMAND[(((i + 1) % 4) + 4) % 4];
  const e = f * f * (3 - 2 * f);
  return a + (b - a) * e;
}
function dailyCurve(season) { return season === 1 ? DAILY.summer : season === 3 ? DAILY.winter : DAILY.normal; }
// Daily shape blended between neighbouring seasons so there is no jump at season boundaries.
export function curveAt(doyFloat, hod) {
  const pos = (doyFloat - DAYS_PER_SEASON / 2) / DAYS_PER_SEASON;
  const i = Math.floor(pos), f = pos - i;
  const e = f * f * (3 - 2 * f);
  const a = dailyCurve(((i % 4) + 4) % 4)[hod], b = dailyCurve((((i + 1) % 4) + 4) % 4)[hod];
  return a + (b - a) * e;
}
export function townBase(s) { return s.towns.reduce((a, t) => a + t.size, 0) * MW_PER_TOWN_SIZE; }

export function computeDemand(s, m, hour = s.hour) {
  const t = timeOf(hour);
  const doyF = t.doy + t.hod / 24;
  return townBase(s) * seasonalMult(doyF) * curveAt(doyF, t.hod) * s.demandNoise * m.demandMult;
}

// Estimated peak demand `daysAhead` days from now, ignoring disasters. Used by the Outlook panel and bots.
export function estimatePeak(s, daysAhead) {
  const t = timeOf(s.hour);
  const y = t.year;
  const growth = DIFFICULTY.townGrowth(y) * daysAhead * s.towns.length;
  const base = (townBase(s) / MW_PER_TOWN_SIZE + growth) * MW_PER_TOWN_SIZE;
  const fut = timeOf(s.hour + daysAhead * 24);
  let peak = 0;
  for (let h = 0; h < 24; h++) peak = Math.max(peak, seasonalMult(fut.doy + 0.5) * curveAt(fut.doy + h / 24, h));
  return base * peak;
}

// ---------- weather & renewables ----------
export function sunFactor(season, hod) {
  const [rise, set, peak] = SUN[season];
  if (hod <= rise || hod >= set) return 0;
  return peak * Math.sin(Math.PI * (hod - rise) / (set - rise));
}
export function windTerrainMult(tile) {
  if (!tile) return 1;
  let m = tile.t === 'hill' ? 1.3 : 1;
  if (tile.coast) m *= 1.2;
  return m;
}
function windCF(w) { return clamp((w - 0.25) / 1.0, 0, 1); }

function updateWeather(s, t) {
  const w = s.weather;
  w.cloud = clamp(w.cloud + (SEASON_CLOUD[t.season] - w.cloud) * 0.05 + (rand(s) - 0.5) * 0.14, 0, 1);
  w.wind = clamp(w.wind + (SEASON_WIND[t.season] - w.wind) * 0.06 + (rand(s) - 0.5) * 0.18, 0, 1.4);
  s.demandNoise = clamp(s.demandNoise + (1 - s.demandNoise) * 0.1 + (rand(s) - 0.5) * 0.02, 0.94, 1.06);
}

// ---------- events ----------
export function eventMods(s) {
  const m = { demandMult: 1, thermalMult: 1, solarMult: 1, windMode: null, hydroInflow: 1, gasMult: 1, hydroOff: false };
  for (const e of s.events.active) {
    const c = e.choice, sev = e.sev;
    switch (e.type) {
      case 'heatwave':
        m.demandMult *= 1 + 0.2 * sev; m.thermalMult *= 0.85;
        if (c === 'centers') m.demandMult *= 0.9; if (c === 'appeal') m.demandMult *= 0.85; break;
      case 'coldsnap':
        m.demandMult *= 1 + 0.2 * sev; m.solarMult *= 0.6;
        if (c !== 'contract') m.gasMult *= 1 + 0.8 * sev; if (c === 'blankets') m.demandMult *= 0.9; break;
      case 'storm':
        m.solarMult *= c === 'stow' ? 0 : 0.3; m.windMode = c === 'spin' ? 'full' : 'off'; break;
      case 'flood':
        m.hydroInflow *= 3; if (c === 'spill') m.hydroOff = true; break;
      case 'drought':
        m.hydroInflow *= 0.15; m.thermalMult *= c === 'save' ? 0.93 : 0.85; break;
      case 'wildfire': m.solarMult *= 0.6; break;
      case 'gasshock': m.gasMult *= c === 'contract' ? 1.3 : 1 + 1.5 * Math.min(sev, 1.6); break;
      default: break;
    }
  }
  return m;
}

function pickEventType(s, season, year) {
  const hasForest = s.map.some((t) => t.t === 'forest');
  const hasHydro = s.plants.some((p) => p.type === 'hydro' || tileAt(s, p.x, p.y)?.riverside);
  const opts = [];
  for (const [k, e] of Object.entries(EVENTS)) {
    let w = e.seasons[season];
    if (e.minYear && year < e.minYear) w = 0;
    if (e.needsForest && !hasForest) w = 0;
    if (k === 'flood' && !hasHydro) w *= 0.3;
    if (k === 'gasshock' && !s.plants.some((p) => p.type === 'gas')) w *= 0.3;
    if (w > 0) opts.push([k, w]);
  }
  let r = rand(s) * opts.reduce((a, o) => a + o[1], 0);
  for (const [k, w] of opts) { r -= w; if (r <= 0) return k; }
  return opts[opts.length - 1][0];
}

function scheduleEvent(s, t) {
  const startHour = (t.day + 1 + (EVENTS.storm.warn)) * 24 + ri(s, 0, 20); // ~2-3 days of warning
  const ft = timeOf(startHour);
  const type = pickEventType(s, ft.season, ft.year);
  const def = EVENTS[type];
  const start = def.warn ? startHour : s.hour + ri(s, 2, 30);
  let region = null;
  if (def.region) {
    let cands = [];
    if (def.needsForest) s.map.forEach((tile, i) => { if (tile.t === 'forest') cands.push([i % GRID_W, Math.floor(i / GRID_W)]); });
    else {
      // storms prefer to aim at where the player has built (otherwise they are meaningless)
      cands = s.plants.length && rand(s) < 0.7 ? s.plants.map((p) => [p.x, p.y]) : [];
      if (!cands.length) for (let i = 0; i < s.map.length; i++) if (s.map[i].t !== 'sea') cands.push([i % GRID_W, Math.floor(i / GRID_W)]);
    }
    const [x, y] = pick(s, cands);
    region = { x: clamp(x + ri(s, -1, 1), 0, GRID_W - 1), y: clamp(y + ri(s, -1, 1), 0, GRID_H - 1), r: def.region };
  }
  const dur = ri(s, def.dur[0], def.dur[1]);
  const ev = { id: s.nextId++, type, start, dur, region, sev: DIFFICULTY.severity(ft.year) };
  s.events.scheduled.push(ev);
  const gap = DIFFICULTY.eventGap(t.year);
  s.events.nextDay = Math.floor(start / 24) + dur + Math.max(1, Math.round(gap * rr(s, 0.6, 1.4)));
  if (def.warn) {
    const days = Math.max(1, Math.round((start - s.hour) / 24));
    addLog(s, `Forecast: ${def.name} expected in about ${days} day${days > 1 ? 's' : ''}${region ? ' (see the circle on the map)' : ''}.`, 'warn');
  }
}

export function inRegion(region, x, y) {
  return region && Math.hypot(x - region.x, y - region.y) <= region.r + 0.25;
}

export function choiceCost(s, choice) { return choice.cost ? Math.round(choice.cost * inflation(s)) : 0; }

// Player (or bot) answers the pending disaster card.
export function resolveEvent(s, choiceId) {
  const ev = s.pendingDecision;
  if (!ev) return { ok: false, msg: 'Nothing to decide.' };
  const def = EVENTS[ev.type];
  let choice = def.choices.find((c) => c.id === choiceId) || def.choices[def.choices.length - 1];
  const cost = choiceCost(s, choice);
  if (cost > 0 && s.money < cost) choice = def.choices[def.choices.length - 1];
  s.money -= choiceCost(s, choice);
  if (choice.happiness) s.happiness = clamp(s.happiness + choice.happiness, 0, 100);
  ev.choice = choice.id;
  ev.end = s.hour + ev.dur * 24;
  s.pendingDecision = null;
  s.events.active.push(ev);
  s.stats.disasters++;
  const hits = applyDamage(s, ev);
  let msg = `${def.name}! You chose: ${choice.label}.`;
  if (hits.length) msg += ` Damaged: ${hits.map((h) => `${PLANTS[h.type].name} (−${Math.round(h.dmg)}%)`).join(', ')}.`;
  addLog(s, msg, 'bad');
  return { ok: true, hits };
}

function damagePlant(s, p, dmg, hits) {
  if (p.wp) dmg *= WEATHERPROOF_DAMAGE;
  dmg = Math.round(dmg);
  if (dmg <= 0) return;
  p.health = Math.max(0, p.health - dmg);
  hits.push({ id: p.id, type: p.type, dmg });
  if (p.health <= 0 && p.status !== 'building') { p.status = 'broken'; p.out = 0; }
}

function applyDamage(s, ev) {
  const hits = [];
  const c = ev.choice, sev = ev.sev;
  if (ev.type === 'storm') {
    for (const p of s.plants) {
      if (!inRegion(ev.region, p.x, p.y)) continue;
      let mult = p.type === 'wind' ? (c === 'stow' ? 0.4 : c === 'spin' ? 2.6 : 1.5) : p.type === 'solar' ? (c === 'stow' ? 0.5 : 1.2) : 0.5;
      if (c === 'crews') mult *= 0.5;
      damagePlant(s, p, 42 * sev * rr(s, 0.6, 1.4) * mult, hits);
    }
  } else if (ev.type === 'flood') {
    for (const p of s.plants) {
      const tile = tileAt(s, p.x, p.y);
      if (p.type === 'hydro') damagePlant(s, p, 60 * sev * rr(s, 0.7, 1.3) * (c === 'spill' ? 0.25 : 1), hits);
      else if (tile.riverside) damagePlant(s, p, 42 * sev * rr(s, 0.6, 1.4) * (c === 'sandbag' ? 0.25 : 1), hits);
    }
  } else if (ev.type === 'wildfire') {
    for (const p of s.plants) if (inRegion(ev.region, p.x, p.y)) damagePlant(s, p, 55 * sev * rr(s, 0.6, 1.4) * (c === 'firebreak' ? 0.4 : 1), hits);
    s.map.forEach((tile, i) => {
      if (tile.t === 'forest' && inRegion(ev.region, i % GRID_W, Math.floor(i / GRID_W)) && rand(s) < 0.6) { tile.t = 'grass'; tile.burnt = s.hour; }
    });
  } else if (ev.type === 'quake') {
    for (const p of s.plants) {
      if (rand(s) < 0.4) damagePlant(s, p, rr(s, 25, 55) * sev, hits);
      if (p.type === 'nuclear') { p.scramUntil = s.hour + (c === 'inspect' ? 24 : 72); p.out = 0; }
    }
  }
  return hits;
}

function processEvents(s) {
  // end finished events
  const ending = s.events.active.filter((e) => s.hour >= e.end);
  for (const e of ending) addLog(s, `The ${EVENTS[e.type].name.toLowerCase()} has passed.`, 'good');
  s.events.active = s.events.active.filter((e) => s.hour < e.end);
  // start due events: pause for the player's decision
  const due = s.events.scheduled.find((e) => e.start <= s.hour);
  if (due) {
    s.events.scheduled = s.events.scheduled.filter((e) => e !== due);
    due.sev = DIFFICULTY.severity(yearOf(s));
    s.pendingDecision = due;
  }
}

// ---------- daily ----------
function dailyUpdate(s, t) {
  const y = t.year;
  s.stats.days = t.day;
  // seasons & years
  if (t.dos === 0 && t.day > 0) {
    const notes = [
      'Spring is here: mild demand, rivers swell and dams fill up. Watch for floods.',
      'Summer! Afternoon air-conditioning peaks. Solar shines; wind is calm.',
      'Autumn: demand eases, the wind picks up, and storms brew.',
      'Winter: the hungriest season. Dark mornings and evenings, weak sun, strong wind.',
    ];
    addLog(s, notes[t.season], 'info');
    if (t.season === 0) {
      addLog(s, `Year ${y + 1} begins. Costs +${Math.round((DIFFICULTY.inflation(y) - 1) * 100)}%, carbon tax ${DIFFICULTY.carbonTax(y).toFixed(2)}/MWh, and disasters are getting stronger.${y === 1 ? ' Nuclear power is now available!' : ''}`, 'warn');
    }
    // new villages appear as the valley grows
    if (rand(s) < Math.min(0.9, 0.4 + 0.12 * y)) {
      const town = placeTown(s, 0.5, true) || placeTown(s, 0.5, false);
      if (town) addLog(s, `A new village, ${town.name}, has popped up!`, 'info');
    }
  }
  // towns grow
  const g = DIFFICULTY.townGrowth(y);
  for (const town of s.towns) town.size += g * rr(s, 0.6, 1.4);
  // gas market
  s.gasIndex = clamp(s.gasIndex + (DIFFICULTY.gasDrift(y) - s.gasIndex) * 0.15 + (rand(s) - 0.5) * 0.12, 0.6, 3);
  // aging and breakdowns
  for (const p of s.plants) {
    if (p.status === 'building' || p.status === 'broken') continue;
    const def = PLANTS[p.type];
    p.health = Math.max(0, p.health - def.aging * (1 + 0.15 * y) * (p.status === 'off' ? 0.3 : 1));
    if (p.status === 'on' && p.health < 35 && rand(s) < (35 - p.health) / 120) {
      p.status = 'broken'; p.out = 0;
      addLog(s, `${def.name} at (${p.x + 1},${p.y + 1}) broke down from old age. Repair it!`, 'bad');
    }
  }
  // disasters
  if (!s.events.scheduled.length && t.day >= s.events.nextDay) scheduleEvent(s, t);
  // money trouble
  if (s.money < 0 && !s.flags.warnedDebt) {
    addLog(s, `You're in debt! If money falls below ${Math.round(debtLimit(s))}, the bank takes over the grid.`, 'bad');
    s.flags.warnedDebt = true;
  }
  if (s.money >= 0) s.flags.warnedDebt = false;
}

// ---------- plant output ----------
// Upgrades: each level adds +50% capacity (and upkeep).
export const levelMult = (p) => 1 + 0.5 * ((p.level || 1) - 1);
export const capOf = (p) => PLANTS[p.type].cap * levelMult(p);
export const energyOf = (p) => (PLANTS[p.type].energy || 0) * levelMult(p);
export const reservoirMax = (p) => PLANTS.hydro.cap * 40 * levelMult(p);
export const MAX_LEVEL = 3;
export function healthFactor(p) { return p.health >= 60 ? 1 : 0.4 + p.health / 100; }
function isRunning(s, p) { return p.status === 'on' && !(p.scramUntil > s.hour); }

export function renewableAvail(s, p, t, m) {
  const def = PLANTS[p.type];
  if (p.type === 'solar') return capOf(p) * healthFactor(p) * sunFactor(t.season, t.hod) * (1 - 0.65 * s.weather.cloud) * m.solarMult;
  if (p.type === 'wind') {
    if (m.windMode === 'off' && inStorm(s, p)) return 0;
    if (m.windMode === 'full' && inStorm(s, p)) return capOf(p) * healthFactor(p);
    return capOf(p) * healthFactor(p) * windCF(s.weather.wind * windTerrainMult(tileAt(s, p.x, p.y)));
  }
  return 0;
}
function inStorm(s, p) { return s.events.active.some((e) => e.type === 'storm' && inRegion(e.region, p.x, p.y)); }

// One hour of dispatch: renewables first, then baseload (ramp-limited), then flexible sources.
function dispatch(s, D, m, t) {
  const src = Object.fromEntries(SOURCE_ORDER.map((k) => [k, 0]));
  const on = s.plants.filter((p) => isRunning(s, p));
  // flexible plants only produce when dispatched below; reset so last hour's output never lingers
  for (const p of s.plants) if (!isRunning(s, p) || p.type === 'gas' || p.type === 'hydro' || p.type === 'battery') p.out = 0;
  const byType = (ty) => on.filter((p) => p.type === ty);

  // hydro inflow
  for (const p of s.plants.filter((q) => q.type === 'hydro' && q.status !== 'building')) {
    p.reservoir = Math.min(reservoirMax(p), p.reservoir + capOf(p) * HYDRO_FLOW[t.season] * 0.5 * m.hydroInflow);
  }
  // renewables
  const ren = [...byType('solar'), ...byType('wind')];
  let renew = 0;
  for (const p of ren) { p.out = renewableAvail(s, p, t, m); renew += p.out; }

  // baseload thermal (nuclear before coal: cheaper to run)
  const thermal = [...byType('nuclear'), ...byType('coal')].map((p) => {
    const def = PLANTS[p.type];
    const cap = capOf(p) * healthFactor(p) * m.thermalMult;
    const step = def.ramp * capOf(p);
    const lo = p.out > 0 ? Math.min(cap, Math.max(def.min * cap, p.out - step)) : 0;
    const hi = Math.max(lo, Math.min(cap, p.out + step));
    return { p, lo, hi };
  });
  let residual = D - renew;
  const loSum = thermal.reduce((a, x) => a + x.lo, 0);
  let extra = clamp(residual, loSum, thermal.reduce((a, x) => a + x.hi, 0)) - loSum;
  for (const x of thermal) { const add = Math.min(extra, x.hi - x.lo); x.p.out = x.lo + add; extra -= add; }
  residual -= thermal.reduce((a, x) => a + x.p.out, 0);

  let wasted = 0, imported = 0;
  if (residual > 0) {
    // hydro
    if (!m.hydroOff) for (const p of byType('hydro')) {
      const give = Math.min(residual, capOf(p) * healthFactor(p), p.reservoir);
      p.out = give; p.reservoir -= give; residual -= give;
    }
    // batteries discharge
    for (const p of byType('battery')) {
      const give = Math.min(residual, capOf(p) * healthFactor(p), p.charge);
      p.out = give; p.charge -= give; residual -= give;
    }
    // gas
    for (const p of byType('gas')) {
      const give = Math.min(residual, capOf(p) * healthFactor(p));
      p.out = give; residual -= give;
    }
    if (s.flags.importOn && residual > 0) { imported = Math.min(residual, D * IMPORT_MW_FRACTION); residual -= imported; }
  } else {
    let surplus = -residual; residual = 0;
    // let batteries soak up spare (cheap) baseload headroom too, not just renewable surplus
    const room = byType('battery').reduce((acc, p) => acc + Math.min(capOf(p) * healthFactor(p), (energyOf(p) - p.charge) / PLANTS.battery.eff), 0) - surplus;
    if (room > 0) {
      let want = room;
      for (const x of thermal) { const add = Math.min(want, x.hi - x.p.out); x.p.out += add; want -= add; surplus += add; }
    }
    for (const p of byType('battery')) {
      const def = PLANTS.battery;
      const take = Math.min(surplus, capOf(p) * healthFactor(p), (energyOf(p) - p.charge) / def.eff);
      p.charge += take * def.eff; p.out = -take; surplus -= take;
    }
    // curtail renewables, then anything left is waste (baseload stuck above demand)
    if (surplus > 0 && renew > 0) {
      const cut = Math.min(surplus, renew);
      for (const p of ren) p.out *= 1 - cut / renew;
      surplus -= cut; wasted += cut;
    }
    wasted += surplus;
  }
  for (const p of on) if (p.type !== 'battery') src[p.type] += p.out; else if (p.out > 0) src.battery += p.out;
  src.import = imported;
  const short = Math.max(0, residual);
  return { src, short, wasted, imported };
}

// ---------- the hourly tick ----------
export function tick(s) {
  if (s.gameOver || s.pendingDecision) return false;
  const t = timeOf(s.hour);
  if (t.hod === 0) dailyUpdate(s, t);
  processEvents(s);
  if (s.pendingDecision) return false;
  simulateHour(s);
  s.hour++;
  checkGameOver(s);
  return true;
}

function simulateHour(s) {
  const t = timeOf(s.hour);
  const y = t.year;
  updateWeather(s, t);
  // construction & repairs
  for (const p of s.plants) {
    if (p.status === 'building') {
      p.progress += 1 / (PLANTS[p.type].build * 24);
      if (p.progress >= 1) {
        p.progress = 1;
        if (p.health <= 0) { p.status = 'broken'; } else { p.status = 'on'; addLog(s, `${PLANTS[p.type].name} is finished and online!`, 'good'); }
      }
    } else if (p.status === 'repairing' && s.hour >= p.until) {
      p.status = 'on'; p.health = 100; addLog(s, `${PLANTS[p.type].name} is repaired and back online.`, 'good');
    }
  }
  const m = eventMods(s);
  const D = computeDemand(s, m);
  const r = dispatch(s, D, m, t);
  const delivered = D - r.short;

  // money
  const infl = DIFFICULTY.inflation(y);
  const tax = DIFFICULTY.carbonTax(y);
  let fuel = 0, upkeep = 0;
  for (const p of s.plants) {
    const def = PLANTS[p.type];
    if (p.out > 0) {
      let f = def.fuel;
      if (p.type === 'gas') f = def.fuel * s.gasIndex * m.gasMult + tax * 0.5;
      if (p.type === 'coal') f += tax;
      fuel += p.out * f;
    }
    if (p.status === 'building') continue;
    upkeep += (def.upkeep * levelMult(p) / 24) * (p.status === 'off' ? OFF_UPKEEP : p.status === 'broken' ? 0.5 : 1);
  }
  const revenue = delivered * PRICE_PER_MWH;
  const importCost = r.imported * IMPORT_PRICE * infl;
  s.money += revenue - fuel - upkeep - importCost;

  // happiness
  const served = D > 0 ? delivered / D : 1;
  const smog = D > 0 ? (r.src.coal * PLANTS.coal.smog + r.src.gas * PLANTS.gas.smog) / D : 0;
  let dh = 0;
  if (served < 0.995) dh -= Math.min(2.2, (1 - served) * 16 * DIFFICULTY.expectation(y));
  else dh += 0.1;
  dh -= smog * 0.06 * DIFFICULTY.eco(y);
  // coal right next to a town is extra unpopular
  let nearby = 0;
  for (const p of s.plants) if (p.type === 'coal' && p.out > 0 && s.towns.some((w) => Math.max(Math.abs(w.x - p.x), Math.abs(w.y - p.y)) <= 1)) nearby++;
  dh -= nearby * 0.02 * DIFFICULTY.eco(y);
  if (nearby && !s.flags.smokeTipShown) { s.flags.smokeTipShown = true; addLog(s, 'People living right next to a coal plant are coughing. Smoky neighbors cost extra happiness.', 'warn'); }
  s.happiness = clamp(s.happiness + dh, 0, 100);

  // stats & history
  const st = s.stats;
  st.delivered += delivered; st.shortMWh += r.short; st.wasted += r.wasted;
  if (r.short > D * 0.005) st.blackoutHours++;
  st.peak = Math.max(st.peak, D);
  const battery = s.plants.filter((p) => p.type === 'battery' && p.status !== 'building');
  const hydro = s.plants.filter((p) => p.type === 'hydro' && p.status !== 'building');
  s.last = {
    hour: s.hour, demand: D, delivered, short: r.short, wasted: r.wasted, src: r.src, smog, served,
    revenue, fuel, upkeep, importCost, dh,
    battery: battery.length ? battery.reduce((a, p) => a + p.charge, 0) / battery.reduce((a, p) => a + energyOf(p), 0) : null,
    reservoir: hydro.length ? hydro.reduce((a, p) => a + p.reservoir, 0) / hydro.reduce((a, p) => a + reservoirMax(p), 0) : null,
  };
  s.history.push({ h: s.hour, d: D, short: r.short, src: r.src });
  if (s.history.length > HISTORY_LEN) s.history.shift();
}

function checkGameOver(s) {
  if (s.gameOver) return;
  if (s.happiness <= 0) s.gameOver = { reason: 'unhappy', text: 'The valley has had enough of the blackouts and smoke, and the towns voted to hand the grid to someone else.' };
  else if (s.money < debtLimit(s)) s.gameOver = { reason: 'bankrupt', text: 'The bank called in its loans. Your grid company is bankrupt.' };
  if (s.gameOver) {
    s.gameOver.hour = s.hour;
    s.gameOver.score = scoreOf(s);
    addLog(s, 'Game over.', 'bad');
  }
}

// The bank's patience grows with the size of your business.
export const debtLimit = (s) => Math.min(DEBT_LIMIT, -townBase(s) * 40);

// ---------- scoring ----------
export function scoreOf(s) {
  const days = s.hour / 24;
  const energy = Math.floor(s.stats.delivered / 10);
  const survival = Math.floor(days * 25);
  const reliability = s.stats.delivered > 0 ? 1 - s.stats.shortMWh / (s.stats.delivered + s.stats.shortMWh) : 1;
  const bonus = Math.floor((energy + survival) * Math.max(0, reliability - 0.9) * 2); // up to +20% for a near-perfect record
  return { energy, survival, bonus, reliability, total: energy + survival + bonus, days };
}

// ---------- player actions ----------
export function buildCost(s, type, x, y) {
  const tile = tileAt(s, x, y);
  let c = PLANTS[type].cost * inflation(s);
  if (tile && tile.t === 'forest') c += TERRAIN.forest.clearCost * inflation(s);
  return Math.round(c);
}

export function canBuild(s, type, x, y) {
  const def = PLANTS[type];
  const tile = tileAt(s, x, y);
  if (!def || !tile) return { ok: false, reason: 'Off the map.' };
  if (def.unlockYear && yearOf(s) < def.unlockYear) return { ok: false, reason: `Unlocks in Year ${def.unlockYear + 1}.` };
  if (s.towns.some((w) => w.x === x && w.y === y)) return { ok: false, reason: 'A town lives here.' };
  if (s.plants.some((p) => p.x === x && p.y === y)) return { ok: false, reason: 'Already built here.' };
  if (!def.terrain.includes(tile.t)) {
    if (type === 'hydro') return { ok: false, reason: 'Dams go on river tiles.' };
    return { ok: false, reason: `Can't build on ${TERRAIN[tile.t].name.toLowerCase()}.` };
  }
  if (def.needsWater && !neighbors8(x, y).some(([a, b]) => ['river', 'sea'].includes(tileAt(s, a, b).t))) return { ok: false, reason: 'Needs river or sea next to it for cooling.' };
  const cost = buildCost(s, type, x, y);
  if (s.money < cost) return { ok: false, reason: `Need ${cost} coins.`, cost };
  return { ok: true, cost };
}

export function build(s, type, x, y) {
  const c = canBuild(s, type, x, y);
  if (!c.ok) return c;
  const tile = tileAt(s, x, y);
  if (tile.t === 'forest') {
    tile.t = 'grass';
    s.happiness = clamp(s.happiness - FOREST_CLEAR_HAPPINESS, 0, 100);
    addLog(s, 'Some folks are sad to see the trees go (−2 happiness).', 'warn');
  }
  s.money -= c.cost;
  const p = makePlant(s, type, x, y);
  s.plants.push(p);
  s.stats.built++;
  addLog(s, `Started building ${PLANTS[type].name} (${PLANTS[type].build} day${PLANTS[type].build > 1 ? 's' : ''}).`, 'info');
  return { ok: true, plant: p };
}

export const repairCost = (s, p) => Math.round(PLANTS[p.type].cost * inflation(s) * REPAIR_COST * (100 - p.health) / 100);
export const weatherproofCost = (s, p) => Math.round(PLANTS[p.type].cost * inflation(s) * WEATHERPROOF_COST);
export const upgradeCost = (s, p) => Math.round(PLANTS[p.type].cost * inflation(s) * 0.7 * (p.level || 1));
export const demolishRefund = (s, p) => Math.round(PLANTS[p.type].cost * inflation(s) * DEMOLISH_REFUND * (p.status === 'building' ? 2 : 1));

export function plantAction(s, id, action) {
  const p = s.plants.find((q) => q.id === id);
  if (!p) return { ok: false, reason: 'No such plant.' };
  const def = PLANTS[p.type];
  switch (action) {
    case 'toggle':
      if (p.status === 'on') { p.status = 'off'; p.out = 0; return { ok: true }; }
      if (p.status === 'off') { p.status = 'on'; return { ok: true }; }
      return { ok: false, reason: 'Can only switch working plants on or off.' };
    case 'repair': {
      if (p.status === 'building' || p.status === 'repairing') return { ok: false, reason: 'Busy.' };
      if (p.health >= 100) return { ok: false, reason: 'Already in perfect shape.' };
      const cost = repairCost(s, p);
      if (s.money < cost) return { ok: false, reason: `Need ${cost} coins.` };
      s.money -= cost; p.status = 'repairing'; p.until = s.hour + 18; p.out = 0;
      addLog(s, `Repair crew sent to ${def.name} (18 hours).`, 'info');
      return { ok: true };
    }
    case 'weatherproof': {
      if (p.wp) return { ok: false, reason: 'Already weatherproofed.' };
      const cost = weatherproofCost(s, p);
      if (s.money < cost) return { ok: false, reason: `Need ${cost} coins.` };
      s.money -= cost; p.wp = true;
      addLog(s, `${def.name} is now weatherproofed (disaster damage −60%).`, 'good');
      return { ok: true };
    }
    case 'upgrade': {
      if ((p.level || 1) >= MAX_LEVEL) return { ok: false, reason: 'Already at max level.' };
      if (p.status === 'building' || p.status === 'repairing' || p.status === 'broken') return { ok: false, reason: 'Fix it up first.' };
      const cost = upgradeCost(s, p);
      if (s.money < cost) return { ok: false, reason: `Need ${cost} coins.` };
      s.money -= cost; p.level = (p.level || 1) + 1; p.status = 'building'; p.progress = 0.5; p.out = 0;
      addLog(s, `Upgrading ${def.name} to level ${p.level} (+50% capacity).`, 'info');
      return { ok: true };
    }
    case 'demolish':
      s.money += demolishRefund(s, p);
      s.plants = s.plants.filter((q) => q !== p);
      addLog(s, `${def.name} demolished.`, 'info');
      return { ok: true };
    default: return { ok: false, reason: 'Unknown action.' };
  }
}

// Capacity you can count on at the evening peak (no sun, average-ish wind).
export function firmCapacity(s, includeBuilding = false) {
  let c = 0;
  for (const p of s.plants) {
    if (p.status === 'broken' || (p.status === 'building' && !includeBuilding)) continue;
    if (p.status === 'off') continue;
    const def = PLANTS[p.type];
    const hf = p.status === 'building' ? 1 : healthFactor(p);
    if (p.type === 'wind') c += capOf(p) * hf * 0.2;
    else if (p.type === 'solar') c += 0;
    else c += capOf(p) * hf;
  }
  return c;
}

// Validates and normalizes an imported/loaded save. Throws with a friendly message if bad.
export function validateState(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('That file is not a Kilowatt Valley save.');
  const s = obj.state && obj.game === 'kilowatt-valley' ? obj.state : obj;
  if (s.version !== SAVE_VERSION) throw new Error('This save is from an incompatible version.');
  const need = ['hour', 'money', 'happiness', 'map', 'towns', 'plants', 'events', 'stats', 'seed'];
  for (const k of need) if (!(k in s)) throw new Error(`Save is missing "${k}".`);
  if (!Array.isArray(s.map) || s.map.length !== GRID_W * GRID_H) throw new Error('Save map is damaged.');
  if (!Array.isArray(s.plants) || s.plants.some((p) => !PLANTS[p.type])) throw new Error('Save has unknown buildings.');
  if (!Number.isFinite(s.money) || !Number.isFinite(s.hour)) throw new Error('Save numbers are damaged.');
  s.history ||= []; s.log ||= []; s.flags ||= { importOn: false };
  return s;
}
