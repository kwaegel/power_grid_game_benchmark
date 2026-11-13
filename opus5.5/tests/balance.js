// Headless balance check: plays many seeded runs with simple bots and prints how long each survives.
// Usage: node tests/balance.js [runs=20]
import {
  newGame, tick, resolveEvent, build, canBuild, plantAction, estimatePeak, firmCapacity, timeOf, tileAt,
  windTerrainMult, scoreOf, repairCost, weatherproofCost, inRegion, buildCost, upgradeCost,
} from '../src/sim.js';
import { GRID_W, GRID_H, PLANTS, EVENTS } from '../src/config.js';

const MAX_DAYS = 400;

function tiles() { const o = []; for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) o.push([x, y]); return o; }
const ALL = tiles();

const bots = {
  idle: { decide: () => 'ride', act() {} },

  // Builds whatever it can afford at random places, never repairs, never prepares.
  careless: {
    decide: (s) => EVENTS[s.pendingDecision.type].choices.at(-1).id,
    act(s, rnd) {
      if (s.hour % 24 !== 12) return;
      if (rnd() < 0.5) return;
      const types = Object.keys(PLANTS);
      const type = types[Math.floor(rnd() * types.length)];
      const spots = ALL.filter(([x, y]) => canBuild(s, type, x, y).ok);
      if (spots.length) { const [x, y] = spots[Math.floor(rnd() * spots.length)]; build(s, type, x, y); }
    },
  },

  // Plans capacity a season ahead, keeps a flexible mix, repairs, weatherproofs, and answers disasters sensibly.
  careful: {
    decide(s) {
      const ev = s.pendingDecision;
      const has = (t) => s.plants.some((p) => p.type === t);
      const inZone = (t) => s.plants.some((p) => p.type === t && inRegion(ev.region, p.x, p.y));
      switch (ev.type) {
        case 'heatwave': return 'centers';
        case 'coldsnap': return s.plants.filter((p) => p.type === 'gas').length >= 2 ? 'contract' : 'blankets';
        case 'storm': return inZone('wind') || inZone('solar') ? 'stow' : 'crews';
        case 'flood': return has('hydro') ? 'spill' : 'sandbag';
        case 'drought': return s.happiness > 40 ? 'save' : 'ride';
        case 'wildfire': return s.plants.some((p) => inRegion(ev.region, p.x, p.y)) ? 'firebreak' : 'ride';
        case 'quake': return has('nuclear') ? 'inspect' : 'ride';
        case 'gasshock': return s.plants.filter((p) => p.type === 'gas').length >= 2 ? 'contract' : 'ride';
        default: return 'ride';
      }
    },
    act(s) {
      if (s.hour % 6 !== 0) return;
      s.flags.importOn = true;
      const t = timeOf(s.hour);
      for (const p of s.plants) {
        if (p.status === 'broken' && s.money > repairCost(s, p)) plantAction(s, p.id, 'repair');
        else if (p.status === 'on' && p.health < 45 && s.money > repairCost(s, p) + 500 && t.hod === 0) plantAction(s, p.id, 'repair');
      }
      // weatherproof plants in forecast zones
      for (const ev of s.events.scheduled) if (ev.region) for (const p of s.plants) {
        if (!p.wp && inRegion(ev.region, p.x, p.y) && s.money > weatherproofCost(s, p) + 300) plantAction(s, p.id, 'weatherproof');
      }
      const need = Math.max(estimatePeak(s, 3), estimatePeak(s, 12)) * 1.25;
      const firm = firmCapacity(s, true);
      const count = (ty) => s.plants.filter((p) => p.type === ty).length;
      let choice = null;
      if (firm < need) {
        const gap = need - firm;
        if (t.year >= 1 && gap > 50 && s.money > buildCost(s, 'nuclear', 0, 0) + 800) choice = 'nuclear';
        else if (count('hydro') < 3 && s.money > buildCost(s, 'hydro', 0, 0)) choice = 'hydro';
        else if (count('gas') <= count('battery') + 1 || t.year < 1) choice = 'gas';
        else choice = 'battery';
      } else if (s.money > 3500) {
        // cheap, clean energy to cut fuel bills and smoke
        choice = count('wind') <= count('solar') ? 'wind' : 'solar';
      }
      if (!choice) return;
      // turn off coal near towns as eco pressure rises
      let best = null, bestScore = -1e9;
      for (const [x, y] of ALL) {
        if (!canBuild(s, choice, x, y).ok) continue;
        const tile = tileAt(s, x, y);
        let sc = 0;
        if (choice === 'wind') sc += windTerrainMult(tile) * 10;
        if (tile.t === 'forest') sc -= 3;
        if (tile.riverside && choice !== 'hydro') sc -= 2;
        sc -= s.plants.filter((p) => Math.hypot(p.x - x, p.y - y) < 2.5).length * 0.7; // spread out vs storms
        if (sc > bestScore) { bestScore = sc; best = [x, y]; }
      }
      if (best) build(s, choice, ...best);
      else {
        const up = s.plants.filter((p) => p.type === (choice === 'nuclear' || choice === 'hydro' ? 'gas' : choice) && p.status === 'on' && (p.level || 1) < 3)
          .sort((a, b) => (a.level || 1) - (b.level || 1))[0];
        if (up && s.money > upgradeCost(s, up) + 300) plantAction(s, up.id, 'upgrade');
      }
    },
  },
};

// Mono-type bots: same housekeeping as `careful`, but only ever build one kind of plant.
function monoBot(type) {
  return {
    decide: bots.careful.decide,
    act(s) {
      if (s.hour % 6 !== 0) return;
      s.flags.importOn = true;
      for (const p of s.plants) if (p.status === 'broken' && s.money > repairCost(s, p)) plantAction(s, p.id, 'repair');
      const need = Math.max(estimatePeak(s, 3), estimatePeak(s, 12)) * 1.25;
      const firmish = type === 'solar' || type === 'wind';
      if (!firmish && firmCapacity(s, true) >= need) return;
      if (firmish && s.money < buildCost(s, type, 0, 0) + 500) return;
      let spot = null, best = -1e9;
      for (const [x, y] of ALL) {
        if (!canBuild(s, type, x, y).ok) continue;
        const sc = (type === 'wind' ? windTerrainMult(tileAt(s, x, y)) * 10 : 0) - (tileAt(s, x, y).t === 'forest' ? 3 : 0);
        if (sc > best) { best = sc; spot = [x, y]; }
      }
      if (spot) build(s, type, ...spot);
      else {
        const up = s.plants.filter((p) => p.type === type && p.status === 'on' && (p.level || 1) < 3)[0];
        if (up && s.money > upgradeCost(s, up) + 300) plantAction(s, up.id, 'upgrade');
      }
    },
  };
}
if (process.env.ABLATE) {
  // careful play, but always "ride it out" and never weatherproof: shows what preparation is worth
  bots['careful-noprep'] = {
    decide: (s) => EVENTS[s.pendingDecision.type].choices.at(-1).id,
    act(s, rnd) { const wp = s.events.scheduled; s.events.scheduled = []; bots.careful.act(s, rnd); s.events.scheduled = wp; },
  };
}
if (process.env.MONO) for (const t of ['coal', 'gas', 'solar', 'wind', 'hydro', 'battery', 'nuclear']) bots[`only-${t}`] = monoBot(t);

function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function runBot(name, seed) {
  const s = newGame(seed);
  const bot = bots[name];
  const rnd = mulberry(seed * 7 + 1);
  while (!s.gameOver && s.hour < MAX_DAYS * 24) {
    if (s.pendingDecision) { resolveEvent(s, bot.decide(s)); continue; }
    bot.act(s, rnd);
    tick(s);
    if (process.env.TRACE && s.hour % (24 * 20) === 0) {
      const c = {}; for (const p of s.plants) c[p.type] = (c[p.type] || 0) + 1;
      console.log(`  d${s.hour / 24} money ${Math.round(s.money)} happy ${s.happiness.toFixed(0)} towns ${s.towns.length} base ${Math.round(s.towns.reduce((a, t) => a + t.size, 0) * 10)} short ${Math.round(s.stats.shortMWh)} bo ${s.stats.blackoutHours} ${JSON.stringify(c)}`);
    }
  }
  return { days: s.hour / 24, reason: s.gameOver?.reason || 'timeout', score: scoreOf(s).total, plants: s.plants.length, towns: s.towns.length, money: Math.round(s.money), happy: Math.round(s.happiness), disasters: s.stats.disasters };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const runs = Number(process.argv[2]) || 20;
  for (const name of Object.keys(bots)) {
    const res = [];
    for (let i = 1; i <= runs; i++) res.push(runBot(name, i * 1013));
    const days = res.map((r) => r.days).sort((a, b) => a - b);
    const reasons = {};
    for (const r of res) reasons[r.reason] = (reasons[r.reason] || 0) + 1;
    const med = days[Math.floor(days.length / 2)];
    console.log(`${name.padEnd(13)} days min ${days[0].toFixed(1)} median ${med.toFixed(1)} max ${days.at(-1).toFixed(1)} | years median ${(med / 40).toFixed(2)} | ends ${JSON.stringify(reasons)} | avg score ${Math.round(res.reduce((a, r) => a + r.score, 0) / runs)}`);
    if (process.env.VERBOSE) for (const r of res) console.log('   ', JSON.stringify(r));
  }
}
