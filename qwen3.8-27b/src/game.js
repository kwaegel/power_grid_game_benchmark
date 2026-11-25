import {
  START, PLOTS, REV_PER_MWH, SELL_REFUND, PLANTS,
  MONTHS, MONTH_DAYS, YEAR_DAYS,
  GROWTH_BASE, GROWTH_PER_YEAR,
  STAB_LOSS_PER_H, STAB_REGEN_PER_H,
  POLLUTION_PER_MWH, POLLUTION_DECAY_PER_DAY, SMOG_THRESHOLD,
  EVENT_CHANCE_BASE, EVENT_CHANCE_PER_YEAR, EVENT_CHANCE_MAX, EVENT_LEAD_DAYS,
  BREAK_CHANCE, BREAK_CHANCE_PER_YEAR, NUCLEAR_REFUEL_CHANCE,
} from "./constants.js";
import { clamp, circGauss } from "./util.js";

// ---------- calendar ----------

export const dayOf = (s) => Math.floor(s.t / 24);
export const hourOf = (s) => s.t % 24;
export const yearOf = (day) => Math.floor(day / YEAR_DAYS) + 1;
export const monthOf = (day) => Math.floor((day % YEAR_DAYS) / MONTH_DAYS);
export const dayOfMonth = (day) => (day % MONTH_DAYS) + 1;

export function seasonOf(day) {
  const m = monthOf(day);
  if (m === 11 || m <= 1) return "winter";
  if (m <= 4) return "spring";
  if (m <= 7) return "summer";
  return "autumn";
}

export const dateLabel = (day) => `${MONTHS[monthOf(day)]} ${dayOfMonth(day)}`;

// ---------- weather ----------

function weatherForDay(s, d) {
  const ev = s.events.find((e) => e.start <= d && d <= e.end);
  if (ev) {
    if (ev.type === "heat") return "hot";
    if (ev.type === "cold") return "cold";
    if (ev.type === "storm") return "storm";
  }
  const r = Math.random();
  if (r < 0.4) return "sunny";
  if (r < 0.7) return "cloudy";
  if (r < 0.9) return "rain";
  return "storm";
}

export function ensureWeather(s, upToDay) {
  if (s.weatherUpTo == null) s.weatherUpTo = -1;
  for (let d = s.weatherUpTo + 1; d <= upToDay; d++) s.weather[d] = weatherForDay(s, d);
  s.weatherUpTo = upToDay;
}

export const weatherOf = (s, d) => {
  const ev = s.events.find((e) => e.start <= d && d <= e.end);
  if (ev) {
    if (ev.type === "heat") return "hot";
    if (ev.type === "cold") return "cold";
    if (ev.type === "storm") return "storm";
  }
  return s.weather[d] || "sunny";
};

// ---------- demand & supply curves ----------

export function demandMW(s, day, h) {
  const doy = day % YEAR_DAYS;
  const seasonal = 1 + 0.4 * circGauss(doy, 115, 45) + 0.25 * circGauss(doy, 55, 40);
  const daily = 1 + 0.08 * Math.max(0, Math.sin(((h - 5) / 14) * Math.PI));
  let ev = 1;
  for (const e of s.events) {
    if (e.start <= day && day <= e.end) {
      if (e.type === "heat" || e.type === "cold") ev *= 1 + e.mag;
    }
  }
  return s.baseDemand * seasonal * daily * ev * (1 + s.noise);
}

export function sunFactor(h, weather) {
  if (h < 5.5 || h > 19.5) return 0;
  const base = Math.sin(((h - 5.5) / 14) * Math.PI);
  const sky = { sunny: 1, hot: 1, cloudy: 0.55, cold: 0.9, rain: 0.35, storm: 0.2 }[weather] ?? 1;
  return base * sky;
}

export function windFactor(t) {
  return clamp(0.55 + 0.45 * Math.sin(t * 0.11) * Math.sin(t * 0.043 + 1.7), 0.1, 1);
}

function plantAvailable(s, p, h, weather, day) {
  if (s.t < p.offlineUntil) return 0;
  const def = PLANTS[p.type];
  switch (p.type) {
    case "solar":
      return def.cap * sunFactor(h, weather);
    case "wind": {
      const w = weather === "storm" ? 0.3 : weather === "rain" ? 0.85 : 1;
      return def.cap * windFactor(s.t) * w;
    }
    case "coal": {
      const smog = s.events.some((e) => e.type === "smog" && e.start <= day && day <= e.end);
      return def.cap * (smog ? 0.5 : 1);
    }
    case "battery":
      return 0;
    default:
      return def.cap; // gas, nuclear
  }
}

const DISPATCH_ORDER = ["solar", "wind", "nuclear", "coal", "gas"];

// ---------- game state ----------

export function newGame() {
  const s = {
    version: 1,
    t: 0,
    funds: START.funds,
    stability: START.stability,
    baseDemand: START.baseDemand,
    noise: 0,
    pollution: 0,
    plants: [
      { id: 1, type: "gas", offlineUntil: 0, offlineReason: "" },
      { id: 2, type: "solar", offlineUntil: 0, offlineReason: "" },
    ],
    nextId: 3,
    nextEventId: 1,
    weather: {},
    weatherUpTo: -1,
    events: [],
    mwh: 0,
    built: 2,
    over: null,
    warnedLowStab: false,
    last: null,
  };
  ensureWeather(s, 5);
  computeStep(s, 0.001);
  return s;
}

// ---------- economy / simulation step ----------

function computeStep(s, dtH) {
  const day = dayOf(s);
  const h = hourOf(s);
  const weather = weatherOf(s, day);
  const demand = demandMW(s, day, h);

  // available output per plant
  const avail = {};
  let genAvail = 0;
  for (const p of s.plants) {
    const a = plantAvailable(s, p, h, weather, day);
    avail[p.id] = a;
    genAvail += a;
  }

  // dispatch: cheapest / freest first; gas last (peaker)
  const plantUse = {};
  let remaining = demand;
  for (const type of DISPATCH_ORDER) {
    for (const p of s.plants) {
      if (p.type !== type) continue;
      const u = Math.min(avail[p.id], Math.max(0, remaining));
      plantUse[p.id] = u;
      remaining -= u;
    }
  }

  // batteries: discharge into shortage, absorb surplus
  let battOut = 0;
  const bats = s.plants.filter((p) => p.type === "battery" && s.t >= p.offlineUntil);
  if (remaining > 0.001) {
    for (const b of bats) {
      const out = Math.min(remaining, PLANTS.battery.cap, b.stored / dtH);
      b.stored -= out * dtH;
      battOut += out;
      remaining -= out;
      if (remaining <= 0.001) break;
    }
  } else {
    let surplus = -remaining;
    for (const b of bats) {
      const chg = Math.min(surplus, PLANTS.battery.cap, (PLANTS.battery.energy - b.stored) / dtH);
      b.stored += chg * dtH;
      surplus -= chg;
      if (surplus <= 0) break;
    }
  }
  for (const b of bats) b.stored = clamp(b.stored, 0, PLANTS.battery.energy);

  const delivered = Math.max(0, Math.min(demand, demand - Math.max(0, remaining)));
  const shortage = Math.max(0, demand - delivered);

  s.last = { demand, genAvail, delivered, battOut, plantUse, weather, day, h, shortage };
  return s.last;
}

export function tick(s, dtH) {
  if (s.over) return;
  const prevDay = dayOf(s);
  s.t += dtH;
  const dayNow = dayOf(s);
  if (dayNow !== prevDay) dailyRollover(s);

  const last = computeStep(s, dtH);
  const { demand, delivered, plantUse } = last;

  // demand noise: slow random walk
  s.noise = clamp(s.noise + (Math.random() - 0.5) * 0.004, -0.05, 0.05);

  // money
  const spike = s.events.some((e) => e.type === "fuel" && e.start <= dayNow && dayNow <= e.end);
  let fuel = 0;
  let maint = 0;
  let coalMWh = 0;
  for (const p of s.plants) {
    const def = PLANTS[p.type];
    const u = plantUse[p.id] || 0;
    fuel += u * def.fuel * (spike && (p.type === "coal" || p.type === "gas") ? 2 : 1);
    maint += def.maint / 24;
    if (p.type === "coal") coalMWh += u * dtH;
  }
  s.funds += (delivered * REV_PER_MWH - fuel - maint) * dtH;
  s.mwh += delivered * dtH;

  // pollution
  s.pollution = clamp(
    s.pollution + coalMWh * POLLUTION_PER_MWH - POLLUTION_DECAY_PER_DAY * (dtH / 24),
    0,
    100
  );

  // stability: shortage is in MW; ignore trivial (<2%) gaps
  const short = shortageOf(last);
  if (short > 0.02 * demand) {
    const frac = Math.min(1, short / demand);
    s.stability -= Math.pow(frac, 0.7) * STAB_LOSS_PER_H * dtH;
  } else if (delivered >= demand * 1.02) {
    s.stability = Math.min(100, s.stability + STAB_REGEN_PER_H * dtH);
  }
  if (s.stability < 25 && !s.warnedLowStab) {
    s.warnedLowStab = true;
    toast("⚠️ The grid is barely holding on!", "bad");
  }
  if (s.stability > 40) s.warnedLowStab = false;

  s.stability = clamp(s.stability, 0, 100);

  if (s.stability <= 0) endGame(s, "blackout");
  else if (s.funds < 0) endGame(s, "broke");
}

const shortageOf = (last) => last.shortage;

// ---------- daily events ----------

function scheduleRegionalEvent(s, d) {
  const target = d + EVENT_LEAD_DAYS[0] + Math.floor(Math.random() * (EVENT_LEAD_DAYS[1] - EVENT_LEAD_DAYS[0] + 1));
  const season = seasonOf(target);
  const weights = {
    heat: season === "summer" ? 3 : season === "spring" ? 1.2 : 0.2,
    cold: season === "winter" ? 3 : season === "autumn" ? 1.2 : 0.2,
    storm: season === "spring" ? 2.5 : season === "autumn" ? 2.5 : 1,
    fuel: 1,
  };
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  let type = "fuel";
  for (const [k, w] of Object.entries(weights)) {
    r -= w;
    if (r <= 0) { type = k; break; }
  }

  let e;
  if (type === "heat") {
    e = { type, start: target, end: target + 1 + Math.floor(Math.random() * 2), mag: 0.3 + Math.random() * 0.15 };
  } else if (type === "cold") {
    e = { type, start: target, end: target + 1 + Math.floor(Math.random() * 2), mag: 0.35 + Math.random() * 0.2 };
  } else if (type === "storm") {
    const candidates = s.plants.filter((p) => s.t >= p.offlineUntil);
    if (candidates.length === 0) return;
    const victim = candidates[Math.floor(Math.random() * candidates.length)];
    e = { type, start: target, end: target + (Math.random() < 0.5 ? 1 : 2), plantId: victim.id };
  } else {
    e = { type: "fuel", start: target, end: target + 2 };
  }
  e.id = s.nextEventId++;
  s.events.push(e);
  const label = { heat: "🔥 Heat wave", cold: "🥶 Cold snap", storm: "🌩️ Storm", fuel: "⛽ Fuel spike" }[e.type];
  toast(`${label} expected in ${e.start - d} days!`, "warn");
}

function eventStartMsg(s, e) {
  const p = e.plantId != null ? s.plants.find((x) => x.id === e.plantId) : null;
  const plantName = p ? PLANTS[p.type].name : "a plant";
  switch (e.type) {
    case "heat": return `🔥 Heat wave! Demand +${Math.round(e.mag * 100)}%`;
    case "cold": return `🥶 Cold snap! Demand +${Math.round(e.mag * 100)}%`;
    case "storm": return `🌩️ Storm hits! ${plantName} is down for ${e.end - e.start + 1} day(s).`;
    case "fuel": return "⛽ Fuel spike! Coal & gas fuel costs ×2.";
    case "refuel": return "☢️ Glow Dome is refuelling — 1 day offline.";
    case "break": return `💥 ${plantName} broke down! 1 day to repair.`;
    case "smog": return "🌫️ Smog day — Coal Puff at half power.";
    default: return "";
  }
}

export function activeEvent(s, d) {
  return (
    s.events.find(
      (e) => e.start <= d && d <= e.end && e.type !== "break" && e.type !== "refuel"
    ) || null
  );
}

export function eventChipLabel(e) {
  switch (e.type) {
    case "heat": return `🔥 heat +${Math.round(e.mag * 100)}%`;
    case "cold": return `🥶 cold +${Math.round(e.mag * 100)}%`;
    case "storm": return "🌩️ storm";
    case "fuel": return "⛽ fuel ×2";
    case "smog": return "🌫️ smog";
    default: return "";
  }
}

export function dailyRollover(s) {
  const d = dayOf(s);
  ensureWeather(s, d + 5);

  // monthly growth
  if (d > 0 && d % MONTH_DAYS === 0) {
    const y = yearOf(d);
    const g = GROWTH_BASE + GROWTH_PER_YEAR * (y - 1);
    s.baseDemand *= 1 + g;
    toast(`🏡 The town is growing! Base demand +${Math.round(g * 100)}% (year ${y})`, "info");
  }

  // events starting today
  for (const e of s.events) {
    if (e.start !== d) continue;
    if (e.plantId != null) {
      const p = s.plants.find((x) => x.id === e.plantId);
      if (p) {
        p.offlineUntil = s.t + 24 * (e.end - e.start + 1);
        p.offlineReason = e.type;
      }
    }
    const msg = eventStartMsg(s, e);
    if (msg) toast(msg, e.type === "smog" ? "warn" : "bad");
  }

  // expire old events
  s.events = s.events.filter((e) => e.end >= d);

  // schedule a new regional event (none pending?)
  const pending = s.events.some((e) => e.start > d && e.type !== "break" && e.type !== "refuel");
  if (!pending) {
    const chance = Math.min(EVENT_CHANCE_MAX, EVENT_CHANCE_BASE + EVENT_CHANCE_PER_YEAR * (yearOf(d) - 1));
    if (Math.random() < chance) scheduleRegionalEvent(s, d);
  }

  // per-plant breakdowns
  for (const p of s.plants) {
    if (s.t < p.offlineUntil) continue;
    if (s.events.some((e) => e.plantId === p.id && e.start > d)) continue;
    const c = BREAK_CHANCE + BREAK_CHANCE_PER_YEAR * (yearOf(d) - 1);
    if (Math.random() < c) {
      s.events.push({ type: "break", start: d + 1, end: d + 1, plantId: p.id, id: s.nextEventId++ });
      toast(`🔧 ${PLANTS[p.type].name} might break down tomorrow — keep spare capacity!`, "warn");
    }
  }

  // nuclear refuelling
  for (const p of s.plants.filter((x) => x.type === "nuclear")) {
    if (s.t < p.offlineUntil) continue;
    if (s.events.some((e) => e.plantId === p.id && e.start > d)) continue;
    if (Math.random() < NUCLEAR_REFUEL_CHANCE) {
      s.events.push({ type: "refuel", start: d + 2, end: d + 2, plantId: p.id, id: s.nextEventId++ });
      toast("☢️ Glow Dome will refuel in 2 days (1 day offline).", "warn");
    }
  }

  // smog
  if (s.pollution >= SMOG_THRESHOLD && !s.events.some((e) => e.type === "smog" && e.start >= d)) {
    const c = s.pollution >= 75 ? 0.15 : 0.08;
    if (Math.random() < c) {
      s.events.push({ type: "smog", start: d + 1, end: d + 1, id: s.nextEventId++ });
      s.pollution = Math.max(0, s.pollution - 15);
      toast("🌫️ Smog is rolling in tomorrow — Coal Puff will run at half power.", "warn");
    }
  }
}

// ---------- player actions ----------

export function canBuild(s, type) {
  const def = PLANTS[type];
  if (s.plants.length >= PLOTS) return { ok: false, why: "All plots are full." };
  if (s.funds < def.cost) return { ok: false, why: `Not enough money (${def.cost} needed).` };
  return { ok: true };
}

export function build(s, type) {
  const c = canBuild(s, type);
  if (!c.ok) return c.why;
  s.funds -= PLANTS[type].cost;
  const p = { id: s.nextId++, type, offlineUntil: 0, offlineReason: "" };
  if (type === "battery") p.stored = 0;
  s.plants.push(p);
  s.built++;
  return null;
}

export function sell(s, plantId) {
  const p = s.plants.find((x) => x.id === plantId);
  if (!p) return;
  s.funds += PLANTS[p.type].cost * SELL_REFUND;
  s.plants = s.plants.filter((x) => x.id !== plantId);
}

// ---------- scoring / end ----------

export function scoreOf(s) {
  const days = dayOf(s);
  return Math.round(days * 10 + s.mwh / 10 + Math.max(0, s.stability) * 2 + Math.max(0, s.funds) / 50);
}

function endGame(s, cause) {
  s.over = {
    cause,
    days: dayOf(s),
    year: yearOf(dayOf(s)),
    score: scoreOf(s),
    mwh: s.mwh,
    plants: s.built,
  };
}

// ---------- forecast (for the UI) ----------

export function forecastDays(s, n = 5) {
  const d0 = dayOf(s);
  ensureWeather(s, d0 + n);
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = d0 + i;
    const avg = (demandMW(s, d, 8) + demandMW(s, d, 14) + demandMW(s, d, 20)) / 3;
    const ev = s.events.find((e) => e.start <= d && d <= e.end);
    let eventLabel = null;
    if (ev) {
      const starting = ev.start === d;
      const base = {
        heat: `heat +${Math.round(ev.mag * 100)}%`,
        cold: `cold +${Math.round(ev.mag * 100)}%`,
        storm: "storm",
        fuel: "fuel ×2",
        smog: "smog",
        break: "breakdown",
        refuel: "refuelling",
      }[ev.type];
      eventLabel = (starting ? "!" : "") + base;
    }
    out.push({ day: d, label: dateLabel(d), weather: weatherOf(s, d), avg, eventLabel });
  }
  return out;
}

// toast is wired up by ui.js (assigned on import)
export let toast = (msg, kind) => console.log(`[toast:${kind}] ${msg}`);
export function setToast(fn) { toast = fn; }
