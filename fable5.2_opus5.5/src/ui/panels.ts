// HTML for the side panel tabs. Pure functions of the game state; buttons carry data-act attributes
// that main.ts turns into actions.
import type { Game } from '../sim/sim';
import { buildTicks, buryCost, lineCost, plantCost, plotsUsed, refurbishCost, upgradeCost, eventName } from '../sim/sim';
import { NODES, nodeDef, distKm } from '../sim/map';
import { P, PLANTS, PLANT_TYPES, SEASON_NAMES, TICKS_PER_DAY, TICKS_PER_SEASON, TICKS_PER_YEAR, infl } from '../sim/params';
import type { PlantType } from '../sim/params';
import type { Unit } from '../sim/state';
import { outlookRows, DEPENDABLE, IMPORT_DEPENDABLE } from '../sim/outlook';
import { weatherForecast } from '../sim/forecastStrip';
import { gasPriceNow, unitAgeYears, yearOf, isFlooded } from '../sim/model';
import { lineUsable, releasePrice } from '../sim/dispatch';
import { escapeHtml, noticeHtml } from './advisor';

// Money: the valley's unnamed currency is written §. Totals are in millions; energy prices per MWh.
export const CUR = '§';
export const fmtM = (v: number) => `${v < 0 ? '−' : ''}${CUR}${Math.abs(v).toFixed(Math.abs(v) < 10 ? 2 : 1)} M`;
export const perMWh = (v: number, digits = 0) => `${CUR}${v.toFixed(digits)}/MWh`;
const act = (o: object) => `data-act='${JSON.stringify(o).replace(/'/g, '&#39;')}'`;

export function dateText(t: number): string {
  const y = Math.floor(t / TICKS_PER_YEAR) + 1;
  const s = Math.floor(t / TICKS_PER_SEASON) % 4;
  const d = Math.floor((t % TICKS_PER_SEASON) / TICKS_PER_DAY) + 1;
  return `Year ${y} · ${SEASON_NAMES[s]} · Day ${d}`;
}
export function shortDate(t: number): string {
  const y = Math.floor(t / TICKS_PER_YEAR) + 1;
  const s = Math.floor(t / TICKS_PER_SEASON) % 4;
  const d = Math.floor((t % TICKS_PER_SEASON) / TICKS_PER_DAY) + 1;
  return `Y${y} · ${SEASON_NAMES[s]} · Day ${d}`;
}
export function whenText(t: number): string {
  return `Y${Math.floor(t / TICKS_PER_YEAR) + 1} ${SEASON_NAMES[Math.floor(t / TICKS_PER_SEASON) % 4]} d${Math.floor((t % TICKS_PER_SEASON) / TICKS_PER_DAY) + 1} ${String(t % 24).padStart(2, '0')}:00`;
}

function marginPill(m: number) {
  const cls = m >= 0.1 ? 'ok' : m >= 0 ? 'mid' : 'low';
  return `<span class="pill ${cls}">${m >= 0 ? '+' : ''}${(m * 100).toFixed(0)}%</span>`;
}

function unitStatus(g: Game, u: Unit): string {
  const t = g.state.tick;
  if (u.status === 'building') return `<span class="pill info">building · ${Math.ceil(u.buildLeft / TICKS_PER_DAY)} days left</span>`;
  if (u.status === 'mothballed') return '<span class="pill mid">mothballed</span>';
  if (u.status === 'reactivating') return `<span class="pill info">returning in ${Math.ceil((u.statusUntil - t) / TICKS_PER_DAY)} days</span>`;
  if (u.status === 'refurbishing') return `<span class="pill info">refurbishing · ${Math.ceil((u.statusUntil - t) / TICKS_PER_DAY)} days</span>`;
  if (t < u.tripUntil) return `<span class="pill low">tripped · back in ${u.tripUntil - t} h</span>`;
  if (t < u.maintUntil) return `<span class="pill mid">maintenance · ${u.maintUntil - t} h</span>`;
  if (isFlooded(g.state, g.world, u.node, t)) return '<span class="pill low">flooded</span>';
  return '<span class="pill ok">online</span>';
}

function unitCard(g: Game, u: Unit): string {
  const spec = PLANTS[u.type];
  const s = g.state;
  const age = unitAgeYears(u);
  const out = u.output;
  const storage = u.type === 'battery' || u.type === 'pumped' || u.type === 'hydro';
  let html = `<div class="unit"><div class="row"><b>${escapeHtml(u.name)}</b>${unitStatus(g, u)}</div>`;
  html += `<div class="kv"><span>Size</span><span>${u.mw} MW${u.energy ? ` · ${u.energy} MWh` : ''}</span>`;
  if (u.status !== 'building') {
    html += `<span>Output</span><span>${out >= 0 ? Math.round(out) + ' MW' : 'charging ' + Math.round(-out) + ' MW'}</span>`;
    html += `<span>Age</span><span>${age.toFixed(1)} of ${u.life} years${age > u.life ? ' <span class="pill low">past design life</span>' : age > u.life - 2 ? ' <span class="pill mid">nearly worn out</span>' : ''}</span>`;
    if (storage) html += `<span>Stored</span><span>${Math.round(u.stored)} MWh (${Math.round((100 * u.stored) / Math.max(1, u.energy))}%) · release above ${perMWh(releasePrice(u))}</span>`;
    if (u.type === 'coal') html += `<span>Coal stock</span><span>${g.coalDaysHeld().toFixed(1)} days</span>`;
  } else {
    html += `<span>Progress</span><span><div class="bar"><div style="width:${(100 * (1 - u.buildLeft / u.buildTotal)).toFixed(0)}%"></div></div></span>`;
    html += `<span>Still to pay</span><span>${fmtM(u.costLeft)}</span>`;
  }
  html += '</div>';
  if (storage && u.status !== 'building') {
    html += `<div class="row" style="margin-top:4px"><span class="muted" style="font-size:12px">Use</span><input type="range" min="-1" max="1" step="0.1" value="${u.savePref}" data-range='${JSON.stringify({ kind: 'setSave', unit: u.id })}'><span class="muted" style="font-size:12px">Save</span></div>`;
  }
  const btns: string[] = [];
  if (u.status === 'online') btns.push(`<button class="btn small" ${act({ kind: 'mothball', unit: u.id })} title="Saves most upkeep; a season to bring back">Mothball</button>`);
  if (u.status === 'mothballed') btns.push(`<button class="btn small" ${act({ kind: 'reactivate', unit: u.id })}>Reactivate (1 season)</button>`);
  if (u.status === 'online' || u.status === 'mothballed') btns.push(`<button class="btn small" ${act({ kind: 'refurbish', unit: u.id })} title="Offline for a season; extends life by ${spec.life / 2} years">Refurbish ${fmtM(refurbishCost(u, s.tick))}</button>`);
  if (spec.thermal && !u.winterised && u.status !== 'retired') btns.push(`<button class="btn small" ${act({ kind: 'winterise', unit: u.id })} title="Protects against cold and ice trips">Winterise ${fmtM(P.winteriseCost * infl(s.tick))}</button>`);
  if (u.status !== 'retired') btns.push(`<button class="btn small danger" ${act({ kind: 'retire', unit: u.id, confirm: u.status === 'building' ? 'Cancel construction? Money spent so far is lost.' : `Retire ${u.name} for good?` })}>${u.status === 'building' ? 'Cancel' : 'Retire'}</button>`);
  html += `<div class="btns">${btns.join('')}</div>`;
  if (spec.needsMaintenance && u.status !== 'building') {
    const done = u.maintDoneYear === yearOf(s.tick);
    html += `<div class="row" style="margin-top:4px"><span class="muted" style="font-size:12px">Maintenance (2 days/yr)${done ? ' · done this year' : ''}</span><select data-select='${JSON.stringify({ kind: 'setMaint', unit: u.id })}'>${[0, 1, 2, 3].map((i) => `<option value="${i}" ${u.maintSeason === i ? 'selected' : ''}>${SEASON_NAMES[i]}</option>`).join('')}<option value="-1" ${u.maintSeason < 0 ? 'selected' : ''}>Skip (riskier)</option></select></div>`;
  }
  return html + '</div>';
}

function buildMenu(g: Game, nodeId: string): string {
  const s = g.state;
  const def = nodeDef(nodeId);
  const free = def.plots - plotsUsed(s, nodeId);
  if (def.plots === 0) return '';
  if (free <= 0) return `<div class="card"><h3>Build</h3><div class="muted">No free plots here.</div></div>`;
  const opts = PLANT_TYPES.map((tp: PlantType) => {
    const spec = PLANTS[tp];
    const ok = spec.allowed(def.traits, def.kind === 'town');
    const cost = plantCost(tp, s.tick);
    const seasons = buildTicks(s, tp) / TICKS_PER_SEASON;
    const deposit = cost * P.constructionDeposit;
    const afford = s.cash - deposit >= -s.creditLimit;
    const reason = !ok ? (tp === 'nuclear' ? 'coast or river, away from towns' : tp === 'hydro' ? 'needs a river' : tp === 'pumped' ? 'needs a hill' : 'not here') : !afford ? 'not enough credit' : '';
    const fit = tp === 'wind' ? (def.traits.includes('ridge') ? ' · great wind' : def.traits.includes('coast') ? ' · steady wind' : ' · weak wind') : tp === 'solar' ? (def.traits.includes('plain') ? ' · great sun' : '') : '';
    return `<button class="buildopt" ${ok && afford ? act({ kind: 'build', type: tp, node: nodeId }) : 'disabled'} title="${spec.name}: ${spec.mw} MW${spec.energy ? ', ' + spec.energy + ' MWh' : ''}. Upkeep ${fmtM(spec.upkeep * infl(s.tick))}/yr. ${tp === 'gas' ? 'Runs on gas at the market price.' : tp === 'coal' ? 'Burns coal; slow to ramp; cannot go below 40%.' : tp === 'nuclear' ? 'Must run at 80-100%.' : ''}">
      <div class="nm">${spec.name} <span class="muted" style="font-weight:600">${spec.mw} MW</span></div>
      <div class="sub">${fmtM(cost)} · ${seasons.toFixed(seasons % 1 ? 1 : 0)} seasons${fit}</div>
      ${reason ? `<div class="sub badtxt">${reason}</div>` : ''}</button>`;
  }).join('');
  return `<div class="card"><h3>Build <span class="muted" style="font-weight:600;font-size:12px">${free} free plot${free > 1 ? 's' : ''} · ${P.constructionDeposit * 100}% deposit now, the rest while it's built</span></h3>${s.approval < P.permitSlowBelow ? '<div class="badtxt" style="font-size:12px;margin-bottom:4px">Low approval is slowing permits: everything takes longer to build.</div>' : ''}<div class="buildgrid">${opts}</div></div>`;
}

export function placePanel(g: Game, sel: { kind: 'node' | 'line'; id: string } | null): string {
  const s = g.state;
  if (!sel) return `<div class="card"><h3>Pick a place</h3><div class="muted">Click a town, site or line on the map to see what is there and what you can do. Empty plots are marked with a +.</div></div>`;
  if (sel.kind === 'line') return linePanel(g, sel.id);
  const def = nodeDef(sel.id);
  let html = `<div class="card"><h3>${escapeHtml(def.name)} <span class="muted" style="font-size:12px;font-weight:600">${def.kind}${def.traits.length && def.kind === 'site' ? ' · ' + def.traits.join(', ') : ''}</span></h3>`;
  const c = s.consumers.find((x) => x.id === def.id);
  if (c) {
    if (!c.active) {
      const r = s.requests.find((x) => x.node === def.id);
      html += `<div class="muted">${r?.decision === 'accept' ? `Joins the grid around ${whenText(r.connectAt)}.` : 'Not connected.'}</div></div>`;
      return html;
    }
    const short = c.demand - c.served;
    const moodV = Math.max(0, Math.min(100, s.approval - c.grievance * 2));
    const mood = moodV > 65 ? 'cheerful' : moodV > 45 ? 'content' : moodV > 25 ? 'grumbling' : 'furious';
    html += `<div class="kv"><span>Demand now</span><span>${Math.round(c.demand)} MW</span><span>Supplied</span><span>${Math.round(c.served)} MW ${short > 0.5 ? `<span class="pill low">${Math.round(short)} MW short</span>` : ''}</span>`;
    if (short > 0.5 && c.cause) html += `<span>Why</span><span class="badtxt">${escapeHtml(c.cause)}</span>`;
    html += `<span>Mood</span><span>${mood}${c.grievance > 1 ? ` · remembers recent blackouts` : ''}</span></div>`;
    const routes = s.lines.filter((l) => l.a === def.id || l.b === def.id);
    html += `<h4>Supply routes</h4>`;
    for (const l of routes) {
      const other = nodeDef(l.a === def.id ? l.b : l.a);
      const inflow = l.a === def.id ? -l.flow : l.flow;
      html += `<div class="row"><a href="#" ${act({ kind: 'selectLine', id: l.id })}>from ${escapeHtml(other.name)}</a><span>${lineUsable(s, l, s.tick) ? `${Math.abs(inflow) < 0.5 ? 'idle' : inflow > 0 ? 'in ' + Math.round(inflow) : 'out ' + Math.round(-inflow)} / ${l.mw} MW` : '<span class="pill low">down</span>'}</span></div>`;
    }
    if (routes.length < 2) html += `<div class="badtxt" style="font-size:12.5px">Only one line feeds ${escapeHtml(def.name)}. If it goes down, so do the lights.</div>`;
    if (def.kind === 'factory') {
      html += `<h4>Interruptible contract</h4><div class="row"><span class="muted" style="font-size:12.5px">Pay ${fmtM(P.interruptibleRetainer * infl(s.tick))}/yr; switched off first in a shortage, at no approval cost.</span><button class="btn small" ${act({ kind: 'interruptible', node: def.id, on: !c.interruptible })}>${c.interruptible ? 'End' : 'Sign'}</button></div>`;
    }
    html += '</div>';
  } else {
    if (def.kind === 'interconnector') {
      const nb = g.world.neighbour(s.tick);
      html += `<div class="kv"><span>Available</span><span>${Math.round(nb.avail * P.interconnectorMW)} of ${P.interconnectorMW} MW</span><span>Import price</span><span>${perMWh(nb.price)}</span><span>Export price</span><span>${perMWh(nb.exportPrice)}</span></div><div class="muted" style="font-size:12.5px;margin-top:4px">The neighbours share our weather. In a regional cold snap their prices soar and they have little to spare.</div>`;
    } else if (def.kind === 'junction') {
      html += `<div class="muted">A substation where lines meet. Nothing can be built here.</div>`;
    } else if (def.kind === 'site') {
      const tips: string[] = [];
      if (def.traits.includes('ridge')) tips.push('strong wind');
      if (def.traits.includes('coast')) tips.push('steady wind and cooling water (nuclear allowed)');
      if (def.traits.includes('plain')) tips.push('good sun');
      if (def.traits.includes('river')) tips.push('hydro and cooling water (nuclear allowed)');
      if (def.traits.includes('hill')) tips.push('pumped storage');
      html += `<div class="muted" style="font-size:12.5px">Good for: ${tips.join('; ')}.</div>`;
      if (def.traits.includes('river')) {
        html += `<div class="row" style="margin-top:6px"><span>Flood wall ${s.floodWalls.includes(def.id) ? '<span class="pill ok">built</span>' : ''}</span>${s.floodWalls.includes(def.id) ? '' : `<button class="btn small" ${act({ kind: 'floodWall', node: def.id })}>Build ${fmtM(P.floodWallCost * infl(s.tick))}</button>`}</div>`;
      }
    }
    html += '</div>';
  }
  const units = s.units.filter((u) => u.node === def.id && u.status !== 'retired');
  if (units.length) html += `<div class="card"><h3>Plant here</h3>${units.map((u) => unitCard(g, u)).join('')}</div>`;
  html += buildMenu(g, def.id);
  if (def.kind !== 'interconnector') html += `<div class="card"><h3>Lines</h3><div class="row"><span class="muted" style="font-size:12.5px">Build a new line from here to anywhere within ${P.lineRangeKm} km. Cost grows with length.</span><button class="btn small" ${act({ kind: 'lineMode', from: def.id })}>New line…</button></div></div>`;
  return html;
}

function linePanel(g: Game, id: string): string {
  const s = g.state;
  const l = s.lines.find((x) => x.id === id);
  if (!l) return '';
  const a = nodeDef(l.a), b = nodeDef(l.b);
  const usable = lineUsable(s, l, s.tick);
  const load = Math.abs(l.flow) / l.mw;
  let html = `<div class="card"><h3>Line ${escapeHtml(a.name)} – ${escapeHtml(b.name)}</h3><div class="kv">
    <span>Capacity</span><span>${l.mw} MW</span>
    <span>Flow now</span><span>${Math.round(Math.abs(l.flow))} MW ${Math.abs(l.flow) > 1 ? `towards ${escapeHtml((l.flow > 0 ? b : a).name)}` : ''} ${usable ? (load > 0.97 ? '<span class="pill low">full</span>' : load > 0.8 ? '<span class="pill mid">busy</span>' : '') : ''}</span>
    <span>Length</span><span>${l.km.toFixed(0)} km</span>
    <span>Type</span><span>${l.buried ? 'buried (storm-proof)' : 'overhead'}</span>
    <span>Status</span><span>${l.damaged ? `<span class="pill low">damaged (${escapeHtml(l.damageCause)})</span>` : !usable ? `<span class="pill mid">switched off (${escapeHtml(l.offCause)})</span>` : '<span class="pill ok">in service</span>'}</span></div>
    <div class="btns" style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
      ${l.mw < 450 ? `<button class="btn small" ${act({ kind: 'upgradeLine', line: l.id })}>+${P.lineUpgradeStep} MW for ${fmtM(upgradeCost(l, s.tick))}</button>` : ''}
      ${!l.buried ? `<button class="btn small" ${act({ kind: 'buryLine', line: l.id })}>Bury for ${fmtM(buryCost(l, s.tick))}</button>` : ''}
      ${l.damaged && s.repairQueue.indexOf(l.id) > 0 ? `<button class="btn small" ${act({ kind: 'repairFirst', line: l.id })}>Repair this first</button>` : ''}
    </div></div>`;
  return html;
}

export function outlookPanel(g: Game): string {
  const s = g.state;
  const rows = outlookRows(s, g.world, 4);
  let html = `<div class="card"><h3>Next four seasons</h3><table class="t"><tr><th>Season</th><th class="num">Peak</th><th class="num">Dependable</th><th class="num">Margin</th></tr>`;
  for (const r of rows) html += `<tr><td>${r.label}</td><td class="num">${Math.round(r.peak)}</td><td class="num">${Math.round(r.dependable)}</td><td class="num">${marginPill(r.margin)}</td></tr>`;
  html += `</table><div class="muted" style="font-size:12px;margin-top:6px">Peak is a hard day: a cold winter evening or hot summer afternoon. Dependable counts wind at ${DEPENDABLE.wind * 100}%, solar at ${DEPENDABLE.solar * 100}% and imports at ${IMPORT_DEPENDABLE * 100}% of their size, because they may not be there when you need them.</div>`;
  html += `<div style="margin-top:6px;font-size:13px"><b>Seasonal outlook:</b> ${escapeHtml(rows[1]?.text ?? '')}</div></div>`;
  // 3-day forecast
  html += `<div class="card"><h3>3-day weather forecast</h3>${forecastSvg(g)}<div class="muted" style="font-size:12px">Bands widen with lead time: the further ahead, the less certain.</div></div>`;
  // known events
  const known = g.world.events.filter((e) => e.warn <= s.tick && e.end > s.tick && e.kind !== 'connection' && e.kind !== 'squirrel');
  if (known.length) {
    html += `<div class="card"><h3>Warnings</h3>`;
    for (const e of known) html += `<div class="row"><span>${eventName(e.kind)}${e.target ? ' · ' + nodeDef(e.target).name : ''}</span><span class="pill ${e.start <= s.tick ? 'low' : 'mid'}">${e.start <= s.tick ? `now · ends ${whenText(e.end)}` : `from ${whenText(e.start)}`}</span></div>`;
    html += '</div>';
  }
  // construction
  const building = s.units.filter((u) => u.status === 'building');
  if (building.length) {
    html += `<div class="card"><h3>Under construction</h3>`;
    for (const u of building) html += `<div class="row"><span>${escapeHtml(u.name)}</span><span class="muted">${Math.ceil(u.buildLeft / TICKS_PER_DAY)} days</span></div><div class="bar"><div style="width:${(100 * (1 - u.buildLeft / u.buildTotal)).toFixed(0)}%"></div></div>`;
    html += '</div>';
  }
  // maintenance
  const maint = s.units.filter((u) => PLANTS[u.type].needsMaintenance && u.status === 'online');
  if (maint.length) {
    html += `<div class="card"><h3>Maintenance schedule</h3><table class="t">`;
    for (const u of maint) html += `<tr><td>${escapeHtml(u.name)}</td><td>${u.maintSeason < 0 ? '<span class="pill low">skipping</span>' : SEASON_NAMES[u.maintSeason]}</td><td>${u.maintDoneYear === yearOf(s.tick) ? '<span class="pill ok">done</span>' : s.tick < u.maintUntil ? '<span class="pill mid">now</span>' : ''}</td></tr>`;
    html += `</table><div class="muted" style="font-size:12px">Each unit is taken off for two days in its season, on a day the rest of the fleet can cover. Change seasons in the place panel.</div></div>`;
  }
  return html;
}

function forecastSvg(g: Game): string {
  const pts = weatherForecast(g, 72, 3);
  const W = 340, Hh = 52;
  const mk = (sel: (p: (typeof pts)[number]) => { mid: number; lo: number; hi: number }, lo: number, hi: number, col: string, label: string, unit: string, y0: number) => {
    const x = (i: number) => 30 + (i / (pts.length - 1)) * (W - 40);
    const y = (v: number) => y0 + Hh - ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * Hh;
    const band = pts.map((p, i) => `${x(i)},${y(sel(p).hi)}`).join(' ') + ' ' + pts.map((p, i) => `${x(pts.length - 1 - i)},${y(sel(pts[pts.length - 1 - i]).lo)}`).join(' ');
    const line = pts.map((p, i) => `${x(i)},${y(sel(p).mid)}`).join(' ');
    const now = sel(pts[0]).mid;
    return `<text x="0" y="${y0 + 12}" font-size="11" font-weight="800" fill="#4a4060">${label}</text>
      <text x="0" y="${y0 + 26}" font-size="11" fill="#8b819b">${unit === '%' ? Math.round(now * 100) : now.toFixed(unit === '°C' ? 0 : 1)}${unit}</text>
      <polygon points="${band}" fill="${col}" opacity="0.35"/><polyline points="${line}" fill="none" stroke="${col}" stroke-width="2.5"/>
      <line x1="30" x2="${W - 10}" y1="${y0 + Hh}" y2="${y0 + Hh}" stroke="#efe5d6"/>`;
  };
  const days = [0, 24, 48, 72].map((k) => `<text x="${30 + (k / 72) * (W - 40)}" y="${3 * (Hh + 14) + 10}" font-size="10" text-anchor="middle" fill="#8b819b">${k === 0 ? 'now' : '+' + k / 24 + 'd'}</text>`).join('');
  return `<svg width="100%" viewBox="0 0 ${W} ${3 * (Hh + 14) + 14}">${mk((p) => p.temp, -15, 35, '#ff9a7a', 'Temp', '°C', 0)}${mk((p) => p.wind, 0, 28, '#5fc79c', 'Wind', ' m/s', Hh + 14)}${mk((p) => p.cloud, 0, 1, '#8ea4d8', 'Cloud', '%', 2 * (Hh + 14))}${days}</svg>`;
}

export function moneyPanel(g: Game): string {
  const s = g.state;
  const debt = Math.max(0, -s.cash);
  const rate = P.interestBase + P.interestSlope * Math.min(2, debt / Math.max(1, s.creditLimit));
  let html = `<div class="card"><h3>Finances</h3><div class="kv">
    <span>Cash</span><span><b>${fmtM(s.cash)}</b></span>
    <span>Credit limit</span><span>${fmtM(s.creditLimit)} (1.5× last year's income)</span>
    <span>Borrowed</span><span>${fmtM(debt)} ${debt > s.creditLimit ? '<span class="pill low">over limit!</span>' : debt > 0.8 * s.creditLimit ? '<span class="pill mid">near limit</span>' : ''}</span>
    <span>Interest</span><span>${(rate * 100).toFixed(1)}% a year (rises with borrowing)</span></div>
    ${s.overLimitTicks > 0 ? `<div class="badtxt" style="margin-top:4px">Over the limit for ${Math.round(s.overLimitTicks / 24)} days. A full season over it means bankruptcy.</div>` : ''}
    <h4>This season vs last</h4>${ledgerTable(s.ledger.cash, s.lastLedger.cash, fmtM)}</div>`;
  // fuel
  const gp = g.world.gasPrice(s.tick);
  html += `<div class="card"><h3>Fuel</h3><div class="kv">
    <span>Gas market</span><span>${perMWh(gp)}</span>
    <span>We pay</span><span>${perMWh(gasPriceNow(s, g.world, s.tick))} ${s.gasFixedPrice ? '<span class="pill ok">fixed this year</span>' : '<span class="pill info">daily price</span>'}</span></div>
    <div class="row" style="margin-top:6px"><span style="font-size:12.5px">Next year: fix gas at ${(P.gasFixPremium * 100).toFixed(0)}% over the price on new year's day</span><button class="btn small ${s.gasFixNext ? 'primary' : ''}" ${act({ kind: 'gasFix', on: !s.gasFixNext })}>${s.gasFixNext ? 'Fixing ✓' : 'Float'}</button></div>
    <div class="row" style="margin-top:6px"><span style="font-size:12.5px">Coal stockpile target: <b>${s.coalStockDays} days</b> (holding ${g.coalDaysHeld().toFixed(1)})</span></div>
    <input type="range" min="2" max="60" step="1" value="${s.coalStockDays}" data-range='${JSON.stringify({ kind: 'coalStock' })}'></div>`;
  // tools for a tight day
  const cool = s.tick < s.conservationCooldownUntil;
  html += `<div class="card"><h3>Tools for a tight day</h3>
    <div class="row"><span style="font-size:12.5px">Conservation appeal: about 5% less demand for a day; small approval cost. ${cool ? `Ready again in ${Math.ceil((s.conservationCooldownUntil - s.tick) / 24)} days.` : s.tick < s.conservationUntil ? '<b>Active now.</b>' : ''}</span><button class="btn small" ${cool ? 'disabled' : act({ kind: 'conservation' })}>Appeal</button></div>
    <h4>Interruptible contracts</h4>`;
  for (const c of s.consumers.filter((x) => x.active && nodeDef(x.id).kind === 'factory')) html += `<div class="row"><span>${nodeDef(c.id).name}</span><button class="btn small ${c.interruptible ? 'primary' : ''}" ${act({ kind: 'interruptible', node: c.id, on: !c.interruptible })}>${c.interruptible ? 'Signed ✓' : `Sign (${fmtM(P.interruptibleRetainer * infl(s.tick))}/yr)`}</button></div>`;
  const order = s.shedOrder ?? [];
  const towns = s.consumers.filter((c) => c.active).map((c) => c.id);
  html += `<h4>Shedding priority</h4>`;
  if (!s.shedOrder) html += `<div class="muted" style="font-size:12.5px">Shortfalls are shared in proportion between everyone who can't be reached.</div><button class="btn small" ${act({ kind: 'shedOrder', order: towns })}>Set an order</button>`;
  else {
    const list = [...order.filter((id) => towns.includes(id)), ...towns.filter((id) => !order.includes(id))];
    html += `<div class="muted" style="font-size:12px">Top goes dark first.</div>`;
    list.forEach((id, i) => {
      html += `<div class="row"><span>${i + 1}. ${nodeDef(id).name}</span>${i > 0 ? `<button class="btn small" ${act({ kind: 'shedOrder', order: [...list.slice(0, i - 1), id, list[i - 1], ...list.slice(i + 1)] })}>▲</button>` : ''}</div>`;
    });
    html += `<button class="btn small" ${act({ kind: 'shedOrder', order: null })}>Share equally again</button>`;
  }
  html += '</div>';
  // crews & hardening
  html += `<div class="card"><h3>Crews &amp; hardening</h3>
    <div class="row"><span>Repair crews: <b>${s.crews}</b> <span class="muted" style="font-size:12px">(extra crews ${fmtM(P.crewCostPerYear * infl(s.tick))}/yr each)</span></span><span><button class="btn small" ${act({ kind: 'crews', n: s.crews - 1 })} ${s.crews <= 1 ? 'disabled' : ''}>−</button> <button class="btn small" ${act({ kind: 'crews', n: s.crews + 1 })}>+</button></span></div>
    <div class="row"><span style="font-size:12.5px">Vegetation budget (${fmtM(P.vegetationCostPerYear * infl(s.tick))}/yr): fewer line faults, smaller wildfires</span><button class="btn small ${s.vegetation ? 'primary' : ''}" ${act({ kind: 'vegetation', on: !s.vegetation })}>${s.vegetation ? 'Funded ✓' : 'Fund'}</button></div>`;
  if (s.repairQueue.length) {
    html += `<h4>Repair queue</h4>`;
    s.repairQueue.forEach((id, i) => {
      const l = s.lines.find((x) => x.id === id)!;
      html += `<div class="row"><span>${i < s.crews ? '🔧 ' : ''}${nodeDef(l.a).name} – ${nodeDef(l.b).name} <span class="muted">(${l.repairLeft} h)</span></span>${i > 0 ? `<button class="btn small" ${act({ kind: 'repairFirst', line: id })}>Do first</button>` : ''}</div>`;
    });
  }
  html += '</div>';
  // requests
  const pend = s.requests.filter((r) => r.decision === 'pending');
  if (pend.length) {
    html += `<div class="card"><h3>Connection requests</h3>`;
    for (const r of pend) {
      const d = nodeDef(r.node);
      html += `<div style="margin-bottom:6px"><b>${d.name}</b> (${d.kind}, ~${Math.round((d.basePeak ?? 0) * 1.1)} MW peak) wants to join around ${whenText(r.connectAt)}. Decide by ${whenText(r.decideBy)}.<div class="btns" style="display:flex;gap:6px;margin-top:4px"><button class="btn small primary" ${act({ kind: 'connection', eventId: r.eventId, accept: true })}>Accept</button><button class="btn small danger" ${act({ kind: 'connection', eventId: r.eventId, accept: false })}>Refuse (−${P.refuseConnectionPenalty} approval)</button></div></div>`;
    }
    html += '</div>';
  }
  return html;
}

export function ledgerTable(cur: Record<string, number>, last: Record<string, number>, fmt: (v: number) => string): string {
  const keys = [...new Set([...Object.keys(cur), ...Object.keys(last)])].sort((a, b) => Math.abs(last[b] ?? cur[b] ?? 0) - Math.abs(last[a] ?? cur[a] ?? 0));
  if (!keys.length) return '<div class="muted">Nothing yet.</div>';
  let sumC = 0, sumL = 0;
  let html = `<table class="t"><tr><th></th><th class="num">This season</th><th class="num">Last season</th></tr>`;
  for (const k of keys) {
    const c = cur[k] ?? 0, l = last[k] ?? 0;
    sumC += c; sumL += l;
    html += `<tr><td>${escapeHtml(k)}</td><td class="num ${c < 0 ? 'badtxt' : c > 0 ? 'good' : ''}">${Math.abs(c) < 1e-6 ? '–' : fmt(c)}</td><td class="num ${l < 0 ? 'badtxt' : l > 0 ? 'good' : ''}">${Math.abs(l) < 1e-6 ? '–' : fmt(l)}</td></tr>`;
  }
  html += `<tr><td><b>Net</b></td><td class="num"><b>${fmt(sumC)}</b></td><td class="num"><b>${fmt(sumL)}</b></td></tr></table>`;
  return html;
}

export function logPanel(g: Game): string {
  const s = g.state;
  const items = [...s.notices].reverse().map((n) => noticeHtml(n, whenText(n.tick))).join('');
  return `<div class="card"><h3>Advisor's log</h3>${items || '<div class="muted">Nothing yet.</div>'}</div>`;
}

export function newLineCost(g: Game, from: string, to: string, mw: number): { ok: boolean; cost: number; km: number } {
  const km = distKm(nodeDef(from), nodeDef(to));
  return { ok: km <= P.lineRangeKm, cost: lineCost(km, mw, g.state.tick), km };
}

export { NODES };
