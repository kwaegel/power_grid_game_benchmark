// Lumen Valley — main UI.
// Plain ES modules, no build step. Game runs in the browser; the same Game
// class runs in the CLI simulation (bin/simulate.mjs).
import { Game } from '../sim/game.js';
import { NODES, START_LINES, SITE_PLOTS, MAP_W, MAP_H, distance, LINE_MAX_RANGE, LINE_COST_PER_KM } from '../sim/map.js';
import { PLANT_TYPES, START_PRICE, START_CASH, SEASONS, TICKS_PER_YEAR } from '../sim/constants.js';
import { seasonOfTick, yearOfTick, seasonIndexOfTick } from '../sim/weather.js';

const STORE_KEY = 'lumen-valley-save-v1';
const SPEED_MULT = { 1: 4, 2: 8, 4: 16 }; // ticks per second at 1x/2x/4x

const game = {
  game: null,
  paused: true,
  speed: 1,
  lastFrame: 0,
  selected: null,   // node or line id
  selectedKind: null, // 'node' | 'line'
  speedBtn: null,
};

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const dateEl = $('date');
const clockEl = $('clock');
const cashEl = $('cash');
const approvalEl = $('approval');
const priceInput = $('price-input');
const causeEl = $('cause');
const advisorEl = $('advisor');
const outlookEl = $('outlook');
const nodeInfoEl = $('node-info');
const nodePanelTitle = document.querySelector('#node-panel h2');
const svg = $('map');
const stripCanvas = $('strip');
const ctx = stripCanvas.getContext('2d');

// ---------- Helpers ----------
function money(n) {
  if (n == null || isNaN(n)) return '—';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return sign + '$' + (abs / 1_000_000).toFixed(1) + 'M';
  if (abs >= 1000) return sign + '$' + Math.round(abs / 1000) + 'k';
  return sign + '$' + Math.round(abs);
}
function pct(x) { return Math.round(x * 100) + '%'; }
function fmtDate(tick) {
  const y = yearOfTick(tick) + 1;
  const season = seasonOfTick(tick);
  const hour = tick % 24;
  const day = Math.floor((tick % 144) / 24) + 1;
  return { year: y, season, hour, day };
}

// ---------- Advisor ----------
const advisorLog = [];
function say(text, kind = 'info') {
  advisorLog.push({ text, kind, at: Date.now() });
  if (advisorLog.length > 12) advisorLog.shift();
  renderAdvisor();
}
function renderAdvisor() {
  advisorEl.innerHTML = advisorLog.map(m => `<div class="msg ${m.kind}">${escapeHtml(m.text)}</div>`).join('');
  advisorEl.scrollTop = advisorEl.scrollHeight;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
let lastEventsLen = 0;
let lastSeasonIdx = -1;
let lastYearIdx = -1;

// ---------- Map rendering ----------
function plantMarker(type, status) {
  const color = {
    coal: 'var(--coal)', gas: 'var(--gas)', nuclear: 'var(--nuclear)',
    hydro: 'var(--hydro)', wind: 'var(--wind)', solar: 'var(--solar)',
    battery: 'var(--battery)', pumped: 'var(--hydro)',
  }[type] || 'var(--muted)';
  return color;
}
function tickColorForLine(cap, flow) {
  if (cap <= 0) return '#c0b8a8';
  const ratio = Math.abs(flow) / cap;
  if (ratio < 0.6) return '#7bc79b';
  if (ratio < 0.85) return '#f4d47c';
  return '#e0705a';
}

let mapSig = null; // signature of last-rendered map content
function renderMap() {
  const g = game.game;
  if (!g) return;
  // Rebuild only when the rendered content could have changed: selection,
  // plants, lines (incl. faults), or active events. Weather text, line flow
  // widths and flow dots are updated in place by updateLiveMapBits() instead,
  // so the DOM under the cursor never gets swapped mid-click.
  const activeEvents = g._activeEvents(g.tick);
  const linesSig = g.lines.map(l => `${l.id}:${l.faultTicksLeft > 0 ? 'f' : ((g.lineFlow ? g.lineFlow(l.id) : 0) > 1 ? 'd' : '')}`).join('|');
  const sig = [
    game.selected, game.selectedKind,
    g.plants.map(p => `${p.id}:${p.status}:${p.ageYears}`).join('|'),
    linesSig,
    activeEvents.map(e => e.type).join('|'),
  ].join('~');
  if (sig === mapSig) return;
  mapSig = sig;
  const st = g.getState();
  const weather = g._weatherAt(g.tick);
  const season = st.season;
  const temp = weather.temp;

  let s = '';
  // The backdrop: sky gradient, sun/moon
  s += `<rect x="0" y="0" width="1000" height="700" fill="#e8f1e0"/>`;
  // simple hills background
  s += `<path d="M0,480 Q200,360 420,430 T900,420 L1000,470 L1000,700 L0,700 Z" fill="#d9e5c8"/>`;
  s += `<path d="M0,600 Q250,520 500,580 T1000,570 L1000,700 L0,700 Z" fill="#cfe0b8"/>`;

  // Wind farm silhouette under weather
  s += `<g font-family="Georgia, serif" font-size="13" fill="#5a6b4a" opacity="0.85">`;
  s += `<text id="wm-seasonyear" x="60" y="35">${season.toUpperCase()} · Year ${st.year}</text>`;
  s += `<text id="wm-weather" x="60" y="55">${temp.toFixed(1)}°C · ${weather.wind.toFixed(1)} m/s wind · ${Math.round(weather.cloud * 100)}% cloud</text>`;
  s += `</g>`;

  // Active event banner
  const active = g._activeEvents(g.tick);
  if (active.length) {
    const sev = Math.round(Math.max(...active.map(e => e.severity)) * 100);
    const label = active.map(e => (e.severity_text || e.type)).join('  ·  ');
    s += `<g><rect x="700" y="16" width="280" height="40" rx="8" fill="#c85a5a" opacity="0.92"/>`;
    s += `<text x="716" y="41" font-size="12" font-weight="700" fill="#fff">⚠ ${escapeHtml(label)} · ${sev}%</text></g>`;
  }

  // Lines first (so nodes sit on top)
  for (const line of g.lines) {
    const a = NODES[line.a];
    const b = NODES[line.b];
    const flow = g.lineFlow ? g.lineFlow(line.id) : 0;
    const cap = line.cap;
    const ratio = cap > 0 ? Math.abs(flow) / cap : 0;
    const color = tickColorForLine(cap, flow);
    const fault = line.faultTicksLeft > 0;
    const w = 4 + ratio * 5;
    s += `<g class="line" data-line="${line.id}" style="cursor:pointer">`;
    s += `<line class="line-base" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#d8cdb8" stroke-width="${w + 3}" stroke-linecap="round"/>`;
    s += `<line class="line-fill" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${fault ? '#c85a5a' : color}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${fault ? '4 4' : 'none'}"/>`;
    // flow dots (base position stored in data-t; updateLiveMapBits animates
    // cx/cy per frame in place — never rebuilds the SVG)
    if (flow > 1 && !fault) {
      const n = Math.min(4, Math.max(1, Math.round(flow / cap * 5)));
      for (let i = 1; i <= n; i++) {
        const t = i / (n + 1);
        const fx = a.x + (b.x - a.x) * t;
        const fy = a.y + (b.y - a.y) * t;
        s += `<circle class="flow-dot" data-t="${t.toFixed(3)}" cx="${fx.toFixed(1)}" cy="${fy.toFixed(1)}" r="3" fill="#3a3226" opacity="0.75"/>`;
      }
    }
    s += `</g>`;
  }

  // Nodes
  for (const [id, node] of Object.entries(NODES)) {
    const plantsHere = g.plants.filter(p => p.nodeId === id);
    const sel = game.selected === id;
    s += `<g class="node" data-node="${id}" style="cursor:pointer">`;
    // hover circle
    s += `<circle cx="${node.x}" cy="${node.y}" r="${sel ? 26 : 20}" fill="${sel ? 'rgba(91,156,122,0.25)' : 'transparent'}" stroke="${sel ? '#5b9c7a' : 'transparent'}" stroke-width="2"/>`;
    if (node.kind === 'site') {
      // Site marker: a rounded square
      s += `<rect x="${node.x - 16}" y="${node.y - 16}" width="32" height="32" rx="8" fill="#fff8e8" stroke="#3a3226" stroke-width="${sel ? 3 : 2}"/>`;
      s += `<text x="${node.x}" y="${node.y + 4}" text-anchor="middle" font-size="18">${siteIcon(id)}</text>`;
    } else if (node.kind === 'town' || node.kind === 'factory') {
      // town: little house
      const mood = townMood(g, id);
      const dark = mood < 0.4;
      s += `<circle cx="${node.x}" cy="${node.y}" r="16" fill="${dark ? '#3d3428' : '#6a8fb5'}" stroke="#3a3226" stroke-width="${sel ? 3 : 2}"/>`;
      s += `<text x="${node.x}" y="${node.y + 5}" text-anchor="middle" font-size="14">${dark ? '🕯️' : '🏘️'}</text>`;
    } else if (node.kind === 'interconnector') {
      s += `<circle cx="${node.x}" cy="${node.y}" r="16" fill="#d4c8b0" stroke="#3a3226" stroke-width="${sel ? 3 : 2}" stroke-dasharray="3 3"/>`;
      s += `<text x="${node.x}" y="${node.y + 5}" text-anchor="middle" font-size="16">↔</text>`;
    }
    // name
    s += `<text x="${node.x}" y="${node.y + 32}" text-anchor="middle" font-size="12" font-weight="600" fill="#3a3226" stroke="#fffdf8" stroke-width="3" paint-order="stroke">${escapeHtml(node.name)}</text>`;
    // plots remaining
    if (node.kind === 'site') {
      const used = plantsHere.filter(p => p.status !== 'mothballed' && p.status !== 'dead').length;
      const total = SITE_PLOTS[id] || 0;
      s += `<text x="${node.x}" y="${node.y + 50}" text-anchor="middle" font-size="11" fill="#5a5143">${used}/${total} built</text>`;
    }
    // plants built list — small colored dots below
    const builtCount = plantsHere.filter(p => p.status !== 'mothballed' && p.status !== 'dead').length;
    for (let i = 0; i < Math.min(builtCount, 5); i++) {
      const p = plantsHere.filter(p => p.status !== 'mothballed' && p.status !== 'dead')[i];
      s += `<circle cx="${node.x - 12 + i * 6}" cy="${node.y - 28}" r="3" fill="${plantMarker(p.type, p.status)}" stroke="#3a3226" stroke-width="0.8"/>`;
    }
    s += `</g>`;
  }

  svg.innerHTML = s;

  // bind node click handlers
  svg.querySelectorAll('.node').forEach(el => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-node');
      game.selected = id;
      game.selectedKind = 'node';
      renderNodePanel();
      renderMap();
    });
  });
  svg.querySelectorAll('.line').forEach(el => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-line');
      game.selected = id;
      game.selectedKind = 'line';
      renderNodePanel();
      renderMap();
    });
  });
  svg.querySelectorAll('.node, .line').forEach(el => {
    el.addEventListener('mouseenter', e => {
      const tip = document.querySelector('.tooltip');
      // skip — no tooltip, panel does the work
    });
  });
}

// In-place per-frame updates for values that change every tick. These touch
// attributes/textContent only — never innerHTML — so the DOM under the cursor
// is never swapped mid-click.
function updateLiveMapBits() {
  const g = game.game;
  if (!g) return;
  const weather = g._weatherAt(g.tick);
  const st = g.getState();
  const wmS = document.getElementById('wm-seasonyear');
  if (wmS) wmS.textContent = `${st.season.toUpperCase()} · Year ${st.year}`;
  const wmW = document.getElementById('wm-weather');
  if (wmW) wmW.textContent = `${weather.temp.toFixed(1)}°C · ${weather.wind.toFixed(1)} m/s wind · ${Math.round(weather.cloud * 100)}% cloud`;
  const phase = (g.tick % 36) / 36 * 0.6;
  for (const line of g.lines) {
    const el = svg.querySelector(`g.line[data-line="${line.id}"]`);
    if (!el) continue;
    const flow = g.lineFlow ? g.lineFlow(line.id) : 0;
    const cap = line.cap;
    const ratio = cap > 0 ? Math.abs(flow) / cap : 0;
    const color = tickColorForLine(cap, flow);
    const w = 4 + ratio * 5;
    const base = el.querySelector('.line-base');
    const fill = el.querySelector('.line-fill');
    if (base) base.setAttribute('stroke-width', String(w + 3));
    if (fill) {
      const fault = line.faultTicksLeft > 0;
      fill.setAttribute('stroke-width', String(w));
      fill.setAttribute('stroke', fault ? '#c85a5a' : color);
    }
    // advance flow dots along the line (same offset as the original animation)
    const a = NODES[line.a];
    const b = NODES[line.b];
    for (const dot of el.querySelectorAll('.flow-dot')) {
      const baseT = parseFloat(dot.getAttribute('data-t'));
      if (!Number.isFinite(baseT)) continue;
      const t = (baseT + phase) % 1;
      dot.setAttribute('cx', (a.x + (b.x - a.x) * t).toFixed(1));
      dot.setAttribute('cy', (a.y + (b.y - a.y) * t).toFixed(1));
    }
  }
}

function siteIcon(id) {
  if (id === 'ridge') return '⛰️';
  if (id === 'plain') return '☀️';
  if (id === 'coast') return '🌊';
  if (id === 'hill') return '⛰️';
  if (id === 'coal') return '⛏️';
  if (id === 'gas') return '🔥';
  if (id === 'hydro') return '💧';
  return '•';
}

function townMood(g, id) {
  // Crude: dark town = recent loss; lit town = served
  const st = g.getState();
  const c = g._consumers().find(x => x.id === id);
  if (!c) return 1;
  const demand = c.baseDemand || 1;
  const lost = Math.max(0, demand - (st.currentDemand / 4));
  const ratio = Math.max(0, 1 - lost / demand);
  return ratio;
}

// ---------- Top bar ----------
function fmtMoney(n) {
  return n < 0 ? `-$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}` : `$${Math.round(n).toLocaleString('en-US')}`;
}

function cashBreakdownText(st) {
  const cb = st.cashBreakdown;
  if (!cb || !cb.items) return '';
  const lines = ['Cash moved this season:'];
  for (const [label, amount] of Object.entries(cb.items)) {
    lines.push(`${label}: ${fmtMoney(amount)}`);
  }
  lines.push(`Net: ${fmtMoney(cb.net)}`);
  return lines.join('\n');
}

function approvalBreakdownText(st) {
  const ab = st.approvalBreakdown;
  if (!ab) return '';
  const lines = ['Approval moved this season:'];
  if (ab.cleanSeason) lines.push(`Clean season: +${ab.cleanSeason.toFixed(1)}`);
  if (ab.lostLoad) lines.push(`Lost load: ${ab.lostLoad.toFixed(1)}`);
  if (ab.price) lines.push(`Price vs fair: ${ab.price >= 0 ? '+' : ''}${ab.price.toFixed(1)}`);
  if (ab.blackout) lines.push(`Blackout: ${ab.blackout.toFixed(1)}`);
  lines.push(`Net: ${ab.net >= 0 ? '+' : ''}${ab.net.toFixed(1)}`);
  return lines.join('\n');
}

function renderTopBar() {
  const g = game.game;
  if (!g) return;
  const st = g.getState();
  const { year, season, hour, day } = fmtDate(g.tick);
  dateEl.textContent = `Year ${year} · ${season[0].toUpperCase() + season.slice(1)} · Day ${day}`;
  const hh = String(hour).padStart(2, '0');
  clockEl.textContent = `${hh}:00`;
  cashEl.textContent = money(st.cash);
  cashEl.title = cashBreakdownText(st);
  approvalEl.textContent = Math.round(st.approval);
  approvalEl.title = approvalBreakdownText(st);
  approvalEl.style.color = st.approval < 20 ? '#c85a5a' : st.approval < 35 ? '#e09a6b' : '#2d6a4f';
  if (priceInput && document.activeElement !== priceInput) priceInput.value = Math.round(st.retailPrice);
  if (causeEl) {
    if (st.shortfallCause) {
      causeEl.textContent = `Short: ${st.shortfallCause}`;
      causeEl.style.display = '';
    } else {
      causeEl.style.display = 'none';
    }
  }
}

// ---------- Strip ----------
function renderStrip() {
  const g = game.game;
  if (!g) return;
  const w = stripCanvas.clientWidth;
  const h = stripCanvas.clientHeight;
  if (stripCanvas.width !== w * 2 || stripCanvas.height !== h * 2) {
    stripCanvas.width = w * 2;
    stripCanvas.height = h * 2;
  }
  const ctx2 = stripCanvas.getContext('2d');
  ctx2.save();
  ctx2.scale(2, 2);
  ctx2.clearRect(0, 0, w, h);
  const data = g.strip();
  const maxVal = Math.max(60, ...data.map(d => Math.max(d.demand || 0, d.served || 0)));
  const cellW = w / data.length;
  const forecastStart = 60 - 24;
  // shade the forecast region
  ctx2.fillStyle = 'rgba(138, 128, 112, 0.10)';
  ctx2.fillRect(forecastStart * cellW, 0, w - forecastStart * cellW, h);
  // bars
  for (let i = 0; i < data.length; i++) {
    const d = data[i];
    if (!d) continue;
    const x = i * cellW;
    const servedH = (d.served || 0) / maxVal * (h - 14);
    const lostH = (d.lost || 0) / maxVal * (h - 14);
    const demandH = (d.demand || 0) / maxVal * (h - 14);
    // served (green)
    ctx2.fillStyle = '#7bc79b';
    ctx2.fillRect(x + 1, h - 12 - servedH, Math.max(1, cellW - 2), servedH);
    // lost (red) stacked on top of served
    ctx2.fillStyle = '#e0705a';
    ctx2.fillRect(x + 1, h - 12 - servedH - lostH, Math.max(1, cellW - 2), lostH);
    // demand line
    ctx2.strokeStyle = '#3a3226';
    ctx2.lineWidth = 1.4;
    ctx2.beginPath();
    const cx = x + cellW / 2;
    const cy = h - 12 - demandH;
    ctx2.lineTo(cx, cy);
    if (i === 0) ctx2.moveTo(cx, cy);
    ctx2.stroke();
  }
  // demand dotted line
  ctx2.strokeStyle = '#3a3226';
  ctx2.setLineDash([3, 3]);
  ctx2.lineWidth = 1.2;
  ctx2.beginPath();
  for (let i = 0; i < data.length; i++) {
    const d = data[i];
    if (!d) continue;
    const cx = i * cellW + cellW / 2;
    const cy = h - 12 - ((d.demand || 0) / maxVal * (h - 14));
    if (i === 0) ctx2.moveTo(cx, cy);
    else ctx2.lineTo(cx, cy);
  }
  ctx2.stroke();
  ctx2.setLineDash([]);
  // history / forecast divider
  const divX = forecastStart * cellW;
  ctx2.strokeStyle = '#8a8070';
  ctx2.setLineDash([4, 3]);
  ctx2.lineWidth = 1;
  ctx2.beginPath();
  ctx2.moveTo(divX, 4);
  ctx2.lineTo(divX, h - 12);
  ctx2.stroke();
  ctx2.setLineDash([]);
  ctx2.fillStyle = '#8a8070';
  ctx2.font = '10px sans-serif';
  ctx2.fillText('forecast', divX + 4, 12);
  // baseline
  ctx2.strokeStyle = '#d8cdb8';
  ctx2.lineWidth = 1;
  ctx2.beginPath();
  ctx2.moveTo(0, h - 12.5);
  ctx2.lineTo(w, h - 12.5);
  ctx2.stroke();
  ctx2.restore();
}

// ---------- Outlook ----------
let lastOutlook = 0;
function renderOutlook() {
  const g = game.game;
  if (!g) return;
  // Outlook has no interactive elements; throttle the 1Hz rebuild.
  const now = Date.now();
  if (now - lastOutlook < 1000) return;
  lastOutlook = now;
  const out = g.outlook();
  const weather = g._weatherAt(g.tick);
  const parts = [];
  parts.push(`<div class="kv"><span>Weather now</span><span>${weather.temp.toFixed(1)}°C · wind ${weather.wind.toFixed(1)} m/s · ${Math.round(weather.cloud * 100)}% cloud</span></div>`);
  for (let s = 1; s <= 4; s++) {
    const f = out[`s${s}`];
    if (!f) continue;
    const margin = f.demand > 0 ? (f.served - f.demand) / f.demand * 100 : 0;
    const kind = f.lost > 0.01 * f.demand ? 'warn' : 'ok';
    parts.push(`<div class="kv"><span>Season +${s} (avg)</span><span>${f.demand.toFixed(0)} MW → ${f.served.toFixed(0)} MW (${margin >= 0 ? '+' : ''}${margin.toFixed(0)}%)</span></div>`);
  }
  // projects
  const projects = g.plants.filter(p => p.status === 'building');
  if (projects.length) {
    parts.push(`<div class="category">Under construction</div>`);
    for (const p of projects) {
      const def = PLANT_TYPES[p.type];
      parts.push(`<p class="muted">${p.type} (${p.nodeId}) — ${Math.round(p.buildTicksLeft / (144) * 100)}% · ${def?.size || '?'} MW</p>`);
    }
  }
  // scheduled maintenance
  const maint = g.plants.filter(p => p.refurbishTicksLeft > 0 || p.status === 'refurbishing');
  if (maint.length) {
    parts.push(`<div class="category">Refurbishing</div>`);
    for (const p of maint) parts.push(`<p class="muted">${p.type} (${p.nodeId})</p>`);
  }
  outlookEl.innerHTML = parts.join('');
}

let panelSig = null;
function panelSignature(g) {
  const sel = game.selected;
  const kind = game.selectedKind;
  if (!sel) return 'empty';
  const plants = g.plants.filter(p => p.nodeId === sel);
  const plantsSig = plants.map(p => `${p.id}:${p.status}:${p.ageYears}`).join('|');
  if (kind === 'line') {
    const line = g.lines.find(l => l.id === sel);
    return ['line', sel, line ? (line.faultTicksLeft > 0 ? 1 : 0) : 'x'].join('|');
  }
  if (kind !== 'node') return ['?', sel].join('|');
  const used = plants.filter(p => p.status !== 'mothballed' && p.status !== 'dead').length;
  const plot = SITE_PLOTS[sel] || 0;
  const afford = Object.entries(PLANT_TYPES).map(([, def]) => (g.cash >= Math.round(def.cost) ? 1 : 0)).join('');
  const refurb = plants
    .filter(p => p.status === 'online' && (p.ageYears >= 22 || p.type === 'coal'))
    .map(p => (g.cash >= Math.round(PLANT_TYPES[p.type].cost * 0.4) ? 1 : 0))
    .join('');
  return ['node', sel, plantsSig, `${used}/${plot}`, afford, refurb].join('~');
}

// In-place per-frame panel updates for values that change every tick
// (plant outputs, flows). Never rebuilds innerHTML — only textContent.
function updateLivePanelBits() {
  const g = game.game;
  if (!g) return;
  const sel = game.selected;
  if (game.selectedKind === 'node' && sel && NODES[sel]) {
    for (const p of g.plants) {
      if (p.nodeId !== sel) continue;
      const el = nodeInfoEl.querySelector(`[data-poud="${p.id}"]`);
      if (el) el.textContent = `${p.status} · ${p.output ? p.output.toFixed(1) : 0} MW · age ${p.ageYears}`;
    }
    const flowEl = nodeInfoEl.querySelector('[data-flow]');
    if (flowEl && g.interconnectorFlow !== undefined) {
      flowEl.textContent = `${g.interconnectorFlow.toFixed(1)} MW`;
    }
  } else if (game.selectedKind === 'line') {
    const line = g.lines.find(l => l.id === sel);
    if (!line) return;
    const flowEl = nodeInfoEl.querySelector('[data-flow]');
    if (flowEl) {
      const flow = g.lineFlow ? g.lineFlow(line.id) : 0;
      const ratio = line.cap > 0 ? Math.abs(flow) / line.cap : 0;
      flowEl.textContent = `${flow.toFixed(1)} MW (${pct(ratio)})`;
    }
  }
}

// ---------- Node panel ----------
function renderNodePanel() {
  const g = game.game;
  if (!g) return;
  const sel = game.selected;
  const sig = panelSignature(g);
  if (sig === panelSig) return;
  panelSig = sig;
  if (!sel) {
    nodePanelTitle.textContent = 'Select a node';
    nodeInfoEl.innerHTML = '<span class="empty">Click a town, site, or line.</span>';
    return;
  }
  if (game.selectedKind === 'node') {
    const node = NODES[sel];
    if (!node) return;
    nodePanelTitle.textContent = node.name;
    let html = `<div class="node-info">`;
    html += `<p><b>${escapeHtml(node.name)}</b> · ${node.kind}</p>`;
    if (node.kind === 'site') {
      const plot = SITE_PLOTS[sel] || 0;
      const used = g.plants.filter(p => p.nodeId === sel && p.status !== 'mothballed' && p.status !== 'dead').length;
      html += `<div class="kv"><span>Plots</span><span>${used}/${plot} used</span></div>`;
      html += `<div class="kv"><span>Traits</span><span>${node.traits?.join(', ') || 'none'}</span></div>`;
      if (used < plot) {
        html += `<div class="category">Build</div>`;
        for (const [type, def] of Object.entries(PLANT_TYPES)) {
          const cost = Math.round(def.cost);
          const afford = g.cash >= cost;
          html += `<button class="build-btn" data-build="${type}" data-site="${sel}" ${afford ? '' : 'disabled'}>${type} <span class="cost">${money(cost)} · ${def.build_seasons} season${def.build_seasons > 1 ? 's' : ''} · ${def.size} MW</span></button>`;
        }
      }
    } else if (node.kind === 'town' || node.kind === 'factory') {
      const c = g._consumers().find(x => x.id === sel);
      html += `<div class="kv"><span>Demand</span><span>${c ? c.baseDemand.toFixed(0) : '?'} MW</span></div>`;
      html += `<div class="kv"><span>Population</span><span>${node.population ? node.population.toLocaleString() : '—'}</span></div>`;
      html += `<div class="kv"><span>Growth</span><span>+${Math.round((node.growth || 0) * 1000) / 10}%/yr</span></div>`;
    } else if (node.kind === 'interconnector') {
      html += `<p class="muted">The neighbouring region's vent. The player can trade 80 MW cap at the import/export price.</p>`;
      html += `<div class="kv"><span>Interconnector flow</span><span data-flow>${g.interconnectorFlow ? g.interconnectorFlow.toFixed(1) : '0.0'} MW</span></div>`;
    }
    // plants here
    const plants = g.plants.filter(p => p.nodeId === sel);
    if (plants.length) {
      html += `<div class="category">Plants here</div>`;
      for (const p of plants) {
        html += `<div class="kv"><span>${p.type}</span><span data-poud="${p.id}">${p.status} · ${p.output ? p.output.toFixed(1) : 0} MW · age ${p.ageYears}</span></div>`;
        if (p.status === 'online' && (p.ageYears >= 22 || p.type === 'coal')) {
          const cost = Math.round(PLANT_TYPES[p.type].cost * 0.4);
          html += `<button class="build-btn" data-refurb="${p.id}" ${g.cash >= cost ? '' : 'disabled'}>Refurb ${p.type} <span class="cost">${money(cost)}</span></button>`;
        }
        if (p.status === 'online') {
          html += `<button class="build-btn" data-mothball="${p.id}">Mothball ${p.type}</button>`;
        }
      }
    }
    html += `</div>`;
    nodeInfoEl.innerHTML = html;
    // bind build buttons
    nodeInfoEl.querySelectorAll('.build-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.getAttribute('data-build');
        const site = btn.getAttribute('data-site');
        if (type && site) {
          const p = g.addPlant(type, site);
          if (p) say(`Laid out a ${type} at ${site}.`, 'ok');
          else say(`Cannot build ${type}: ${site} is full or you lack cash.`, 'warn');
          renderNodePanel(); renderMap(); renderTopBar(); renderStrip(); renderOutlook();
        }
        const refurbId = btn.getAttribute('data-refurb');
        if (refurbId) {
          if (g.refurbishPlant(refurbId)) say('Refurbishing started.', 'ok');
          else say('Cannot refurbish: insufficient cash.', 'warn');
          renderNodePanel(); renderMap(); renderTopBar(); renderStrip(); renderOutlook();
        }
        const mothId = btn.getAttribute('data-mothball');
        if (mothId) {
          if (g.mothballPlant(mothId)) say('Mothballed.', 'info');
          else say('Cannot mothball.', 'warn');
          renderNodePanel(); renderMap(); renderTopBar(); renderStrip(); renderOutlook();
        }
      });
    });
    return;
  }
  // line panel
  const line = g.lines.find(l => l.id === sel);
  if (!line) { nodeInfoEl.innerHTML = '<span class="empty">Not found.</span>'; return; }
  nodePanelTitle.textContent = 'Line';
  const a = NODES[line.a], b = NODES[line.b];
  const flow = g.lineFlow ? g.lineFlow(line.id) : 0;
  const fault = line.faultTicksLeft > 0;
  const ratio = line.cap > 0 ? Math.abs(flow) / line.cap : 0;
  nodeInfoEl.innerHTML = `<div class="node-info">
    <p><b>${escapeHtml(a.name)} → ${escapeHtml(b.name)}</b></p>
    <div class="kv"><span>Capacity</span><span>${line.cap} MW</span></div>
    <div class="kv"><span>Flow</span><span data-flow>${flow.toFixed(1)} MW (${pct(ratio)})</span></div>
    <div class="kv"><span>Status</span><span>${fault ? 'faulty — out of service' : 'online'}</span></div>
    ${!fault ? `<button class="build-btn" id="repair-line">Repair line</button>` : ''}
  </div>`;
  const repair = nodeInfoEl.querySelector('#repair-line');
  if (repair) repair.addEventListener('click', () => {
    if (g.repairLine && g.repairLine(line.id)) say('Line repaired.', 'ok');
    renderNodePanel(); renderMap();
  });
}

// ---------- Game loop ----------
let acc = 0;
function tick() {
  const g = game.game;
  if (g) {

  if (!game.paused && !g.lost && !g.result) {
    const sps = SPEED_MULT[game.speed] || 4;
    acc += (Date.now() - game.lastFrame) / 1000 * sps;
    let steps = Math.floor(acc);
    acc -= steps;
    // clamp per frame to avoid spiral
    steps = Math.min(steps, 32);
    for (let i = 0; i < steps; i++) g.tickOne();
  } else {
    acc = 0;
  }
  game.lastFrame = Date.now();

  // periodic re-render
  if (g) {
    const st = g.getState();
    // new events?
    if (g.eventsLog.length > lastEventsLen) {
      for (let i = lastEventsLen; i < g.eventsLog.length; i++) {
        const ev = g.eventsLog[i];
        const kind = /warn|fail|short|fire|storm|trip|damage/i.test(ev.type || '') ? 'warn' : 'info';
        say(ev.text || ev.severity_text || ev.type, kind);
      }
      lastEventsLen = g.eventsLog.length;
    }
    const year = yearOfTick(g.tick);
    if (year !== lastYearIdx) {
      lastYearIdx = year;
      say(`Year ${year + 1} begins.`, 'info');
    }
    const season = seasonOfTick(g.tick);
    if (season !== lastSeasonIdx) {
      lastSeasonIdx = season;
      say(`Season: ${season}.`, 'info');
    }
    if (g.result && !game._endShown) { game._endShown = true; showEndScreen(g); }
    renderTopBar();
    renderMap();
    updateLiveMapBits();
    renderStrip();
    renderOutlook();
    renderNodePanel();
    updateLivePanelBits();
  }
  }
  requestAnimationFrame(tick);
}

// ---------- End screen ----------
function showEndScreen(g) {
  const overlay = $('end');
  overlay.style.display = 'flex';
  const win = g.result === 'win';
  $('end-title').textContent = win ? 'Charter complete' : 'Charter ended';
  $('end-title').className = win ? 'win' : 'loss';
  $('end-sub').textContent = win
    ? 'You kept the valley lit for the full sixteen years.'
    : `Did not finish the charter${g.lost ? ' — ' + g.lost : ''}.`;
  const st = g.getState();
  // Year-by-year bars: lost load per year (small), plus energy mix and worst blackout
  const yearStats = st.yearStats || [];
  const maxYear = Math.max(1, ...yearStats.map(y => y.lost));
  const bars = yearStats.map((y, i) => {
    const h = y.lost > 0 ? Math.max(2, Math.round((y.lost / maxYear) * 34)) : 2;
    return `<div class="y-bar" title="Year ${i + 1}: lost ${Math.round(y.lost)} MWh"><i style="height:${h}px"></i><span>${i + 1}</span></div>`;
  }).join('');
  const mixByType = {};
  for (const p of st.plants) {
    if (p.status === 'dead' || p.status === 'mothballed') continue;
    mixByType[p.type] = (mixByType[p.type] || 0) + p.size;
  }
  const mixTotal = Object.values(mixByType).reduce((a, b) => a + b, 0) || 1;
  const mix = Object.entries(mixByType).sort((a, b) => b[1] - a[1]).map(([t, n]) =>
    `<div class="mix-row"><span class="mix-dot" style="background:${plantMarker(t, 'online')}"></span><span class="mix-name">${t}</span><b>${Math.round(n / mixTotal * 100)}%</b></div>`).join('');
  const worstYear = yearStats.reduce((best, y, i) => (y.lost > (best ? yearStats[best].lost : -1) ? i : best), null);
  const worst = worstYear != null ? `Year ${worstYear + 1} (${Math.round(yearStats[worstYear].lost)} MWh lost)` : '—';
  $('end-stats').innerHTML = `
    <div class="stat"><span class="muted">Year reached</span><b>${st.year}</b></div>
    <div class="stat"><span class="muted">Cash</span><b>${money(st.cash)}</b></div>
    <div class="stat"><span class="muted">Approval</span><b>${Math.round(st.approval)}</b></div>
    <div class="stat"><span class="muted">Score</span><b>${st.score}</b></div>
    <div class="stat wide"><span class="muted">Worst blackout</span><b>${worst}</b></div>
    <div class="stat wide"><span class="muted">Energy mix</span><div class="mix">${mix || '<span class="muted">—</span>'}</div></div>
    <div class="stat wide"><span class="muted">Lost load per year (MWh)</span><div class="bars">${bars || '<span class="muted">—</span>'}</div></div>
  `;
  $('end-seed').textContent = `Seed ${g.seed} · ${g.mode}`;
}

// ---------- New game ----------
function newGame(seed, mode) {
  game.game = new Game({ seed, mode: mode || 'standard' });
  game.paused = false;
  game.speed = 1;
  game._endShown = false;
  updateSpeedButtons();
  game.selected = null;
  game.selectedKind = null;
  lastEventsLen = 0;
  mapSig = null; panelSig = null; lastOutlook = 0;
  lastYearIdx = -1;
  lastSeasonIdx = -1;
  advisorLog.length = 0;
  renderAdvisor();
  say('Welcome to the Co-op. The first year is the tutorial — keep building and the valley will be okay.', 'info');
  $('start').style.display = 'none';
  $('end').style.display = 'none';
  renderTopBar();
  renderMap();
  renderStrip();
  renderOutlook();
  renderNodePanel();
  game.lastFrame = Date.now();
}

// ---------- Wire-up ----------
$('start-btn').addEventListener('click', () => {
  const raw = $('seed-input').value.trim();
  const seed = raw ? parseInt(raw, 10) : Math.floor(Math.random() * 1_000_000);
  const mode = $('mode-input').value;
  newGame(seed, mode);
});
$('restart-btn').addEventListener('click', () => {
  $('end').style.display = 'none';
  $('seed-input').value = '';
  $('start').style.display = 'flex';
  game.game = null;
});
$('export-btn').addEventListener('click', exportSave);
$('import-btn').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (f) importSave(f);
  e.target.value = '';
});
if (priceInput) {
  priceInput.addEventListener('change', () => {
    const v = parseFloat(priceInput.value);
    if (!Number.isFinite(v) || v < 5) { priceInput.value = game.game ? Math.round(game.game.retailPrice) : 60; return; }
    if (game.game) { game.game.setPrice(v); }
    renderTopBar();
  });
}
$('b-pause').addEventListener('click', () => { game.paused = !game.paused; updateSpeedButtons(); });
$('b-1').addEventListener('click', () => { game.paused = false; game.speed = 1; updateSpeedButtons(); });
$('b-2').addEventListener('click', () => { game.paused = false; game.speed = 2; updateSpeedButtons(); });
$('b-4').addEventListener('click', () => { game.paused = false; game.speed = 4; updateSpeedButtons(); });
function updateSpeedButtons() {
  $('b-pause').classList.toggle('active', game.paused);
  $('b-1').classList.toggle('active', !game.paused && game.speed === 1);
  $('b-2').classList.toggle('active', !game.paused && game.speed === 2);
  $('b-4').classList.toggle('active', !game.paused && game.speed === 4);
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); game.paused = !game.paused; updateSpeedButtons(); }
  else if (e.key === '1') { game.paused = false; game.speed = 1; updateSpeedButtons(); }
  else if (e.key === '2') { game.paused = false; game.speed = 2; updateSpeedButtons(); }
  else if (e.key === '4') { game.paused = false; game.speed = 4; updateSpeedButtons(); }
});

// Export / import save
function exportSave() {
  let raw = null;
  try { raw = localStorage.getItem(STORE_KEY); } catch (e) {}
  if (!raw && game.game) {
    try { raw = JSON.stringify(game.game.save()); } catch (e) {}
  }
  if (!raw) { say('No save to export yet — start a game first.', 'warn'); return; }
  const blob = new Blob([raw], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'lumen-valley-save.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  say('Save exported as lumen-valley-save.json', 'info');
}

function importSave(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const obj = JSON.parse(reader.result);
      const loaded = Game.load(obj);
      if (!loaded) throw new Error('invalid save');
      try { localStorage.setItem(STORE_KEY, JSON.stringify(loaded.save())); } catch (e) {}
      mapSig = null; panelSig = null; lastOutlook = 0;
      game.game = loaded;
      game.paused = false;
      game.speed = 1;
      game._endShown = false;
      updateSpeedButtons();
      $('start').style.display = 'none';
      $('end').style.display = 'none';
      $('seed-input').value = '';
      renderTopBar(); renderMap(); renderStrip(); renderOutlook(); renderNodePanel();
      say('Imported save — welcome back to the Co-op.', 'info');
    } catch (e) {
      say('That file is not a valid Lumen Valley save.', 'warn');
    }
  };
  reader.onerror = () => say('Could not read that file.', 'warn');
  reader.readAsText(file);
}

// Save/load cycle
function saveGame() {
  if (!game.game) return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(game.game.save()));
  } catch (e) { /* storage full or unavailable */ }
}
function loadGame() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    return Game.load(JSON.parse(raw));
  } catch { return null; }
}
setInterval(saveGame, 30000);
window.addEventListener('beforeunload', saveGame);

// Try to load an existing save, else start at start screen
const existing = loadGame();
if (existing) {
  mapSig = null; panelSig = null; lastOutlook = 0;
  game.game = existing;
  game.paused = false;
  game.speed = 1;
  updateSpeedButtons();
  $('start').style.display = 'none';
  say('Resumed your last run.', 'info');
  renderTopBar();
  renderMap();
  renderStrip();
  renderOutlook();
  renderNodePanel();
}

// Expose for debugging / e2e tests
window.__game = game;

requestAnimationFrame(() => { game.lastFrame = Date.now(); requestAnimationFrame(tick); });
