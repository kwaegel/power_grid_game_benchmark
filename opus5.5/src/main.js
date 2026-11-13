// Game controller: main loop, HUD, panels, modals, input, tutorial coach.
import {
  MS_PER_HOUR, PLANTS, PLANT_ORDER, SOURCE_ORDER, SOURCE_COLORS, SOURCE_LABELS, EVENTS, TERRAIN, SEASONS,
  DAYS_PER_SEASON, IMPORT_PRICE, DIFFICULTY, GRID_W, GRID_H,
} from './config.js';
import {
  newGame, tick, timeOf, resolveEvent, canBuild, build, plantAction, estimatePeak, firmCapacity, scoreOf,
  tileAt, windTerrainMult, repairCost, weatherproofCost, upgradeCost, demolishRefund, capOf, energyOf, reservoirMax,
  choiceCost, inflation, MAX_LEVEL, debtLimit, healthFactor,
} from './sim.js';
import { MapRenderer } from './render.js';
import { drawChart } from './chart.js';
import { drawPlant, drawEventIcon, drawSeasonIcon, drawWeatherIcon, drawTown } from './icons.js';
import { saveGame, loadGame, hasSave, clearSave, exportSave, readImportFile, loadScores, recordScore, loadSettings, saveSettings, saveLabel } from './storage.js';
import { sfx, setSound } from './audio.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');

const app = {
  s: null, speed: 1, paused: true, acc: 0, buildType: null, selected: null, hover: null, mouse: null,
  modal: null, settings: loadSettings(), netHist: [], lastLogLen: 0, lastShort: 0, lastHudAt: 0,
  confirmDemolish: null, titleAnim: null,
};
setSound(app.settings.sound);
window.__kv = app; // handy for debugging and automated play-tests

const renderer = new MapRenderer($('map'));
app.renderer = renderer;

// ---------------- build panel ----------------
function iconCanvas(type, size = 46) {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = size * dpr; c.height = size * dpr;
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  g.fillStyle = '#f5f9ee'; g.fillRect(0, 0, size, size);
  drawPlant(g, { type, status: 'on', frac: 0.7, angle: 0.4, health: 100, chargeFrac: 0.6 }, size / 2, size / 2 - 1, size * 0.95, 0);
  return c;
}
function buildCards() {
  const list = $('buildList');
  list.innerHTML = '';
  PLANT_ORDER.forEach((type, i) => {
    const def = PLANTS[type];
    const b = document.createElement('button');
    b.className = 'bcard'; b.dataset.type = type;
    b.appendChild(iconCanvas(type));
    b.insertAdjacentHTML('beforeend', `<span class="nm">${def.name}</span><span class="meta"><span class="cost" data-cost></span><span>${type === 'battery' ? `${def.cap} MW · 4h` : `${def.cap} MW`}</span></span><span class="key">${i + 1}</span>`);
    b.addEventListener('click', () => selectBuild(type));
    b.addEventListener('mouseenter', (e) => showTip(e.currentTarget, plantTipHTML(type)));
    b.addEventListener('mouseleave', hideTip);
    list.appendChild(b);
  });
}
function plantTipHTML(type) {
  const def = PLANTS[type];
  const s = app.s;
  const infl = s ? inflation(s) : 1;
  const fuel = type === 'gas' ? `~${(def.fuel * (s?.gasIndex || 1)).toFixed(2)}` : def.fuel.toFixed(2);
  return `<b>${def.name}</b> · ${def.kind}<br>${def.blurb}<div class="tags">${def.tags.map((t) => `<span>${t}</span>`).join('')}</div>
  <div style="margin-top:6px">Cost <b>${fmt(def.cost * infl)}</b> · upkeep ${fmt(def.upkeep)}/day${def.fuel ? ` · fuel ${fuel}/MWh` : ''} · builds in ${def.build} day${def.build > 1 ? 's' : ''}</div>
  ${def.unlockYear && s && timeOf(s.hour).year < def.unlockYear ? `<div style="margin-top:4px">🔒 Unlocks in Year ${def.unlockYear + 1}</div>` : ''}`;
}
function refreshBuildCards() {
  const s = app.s; if (!s) return;
  const infl = inflation(s);
  const year = timeOf(s.hour).year;
  for (const b of document.querySelectorAll('.bcard')) {
    const def = PLANTS[b.dataset.type];
    const cost = Math.round(def.cost * infl);
    const locked = def.unlockYear && year < def.unlockYear;
    b.querySelector('[data-cost]').textContent = locked ? `Year ${def.unlockYear + 1}` : `◉ ${fmt(cost)}`;
    b.classList.toggle('locked', !!locked);
    b.classList.toggle('poor', !locked && s.money < cost);
    b.classList.toggle('sel', app.buildType === b.dataset.type);
  }
}
function selectBuild(type) {
  if (!app.s || app.s.gameOver) return;
  const def = PLANTS[type];
  if (def.unlockYear && timeOf(app.s.hour).year < def.unlockYear) { toast(`${def.name} unlocks in Year ${def.unlockYear + 1}.`); sfx.error(); return; }
  app.buildType = app.buildType === type ? null : type;
  closeInspector();
  sfx.click();
  refreshBuildCards();
}

// ---------------- map input ----------------
const mapEl = $('map');
mapEl.addEventListener('mousemove', (e) => {
  const r = mapEl.getBoundingClientRect();
  app.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
  app.hover = renderer.tileAtPoint(app.mouse.x, app.mouse.y);
  updatePlaceTip();
});
mapEl.addEventListener('mouseleave', () => { app.hover = null; app.mouse = null; updatePlaceTip(); });
mapEl.addEventListener('contextmenu', (e) => { e.preventDefault(); cancelModes(); });
mapEl.addEventListener('click', (e) => {
  const s = app.s; if (!s || s.gameOver) return;
  const r = mapEl.getBoundingClientRect();
  const tile = renderer.tileAtPoint(e.clientX - r.left, e.clientY - r.top);
  if (!tile) { closeInspector(); return; }
  if (app.buildType) {
    const res = build(s, app.buildType, tile.x, tile.y);
    if (res.ok) {
      sfx.build();
      if (!e.shiftKey) app.buildType = null;
      refreshBuildCards(); updateHUD(true);
    } else { sfx.error(); toast(res.reason); }
    updatePlaceTip();
    return;
  }
  const plant = s.plants.find((p) => p.x === tile.x && p.y === tile.y);
  const town = s.towns.find((w) => w.x === tile.x && w.y === tile.y);
  app.selected = plant ? { kind: 'plant', id: plant.id, x: tile.x, y: tile.y } : town ? { kind: 'town', id: town.id, x: tile.x, y: tile.y } : { kind: 'tile', x: tile.x, y: tile.y };
  app.confirmDemolish = null;
  sfx.click();
  renderInspector(true);
});

function updatePlaceTip() {
  const tip = $('placeTip');
  const s = app.s;
  if (!s || !app.buildType || !app.hover || !app.mouse) { tip.classList.add('hidden'); return; }
  const { x, y } = app.hover;
  const c = canBuild(s, app.buildType, x, y);
  const tile = tileAt(s, x, y);
  const notes = [];
  if (c.ok || c.cost) {
    if (app.buildType === 'wind') { const m = windTerrainMult(tile); notes.push(m > 1 ? `<span class="good">Wind ×${m.toFixed(2)} here${tile.t === 'hill' ? ' (hills)' : ''}${tile.coast ? ' (coast)' : ''}</span>` : 'Plain wind. Hills or coast blow harder.'); }
    if (tile.t === 'forest') notes.push(`Clearing the forest costs extra and makes folks a little sad.`);
    if (tile.riverside && app.buildType !== 'hydro') notes.push('Riverside: at risk in floods.');
    if (app.buildType === 'coal' && s.towns.some((w) => Math.max(Math.abs(w.x - x), Math.abs(w.y - y)) <= 1)) notes.push('<span class="bad">Right next to a town: smoky neighbors are extra unhappy.</span>');
    if (app.buildType === 'hydro') notes.push('Dams store river water for when you need it.');
  }
  tip.innerHTML = c.ok ? `<b>${PLANTS[app.buildType].name}</b>: <b>◉ ${fmt(c.cost)}</b>${notes.length ? '<br>' + notes.join('<br>') : ''}` : `<span class="bad">${c.reason}</span>${notes.length ? '<br>' + notes.join('<br>') : ''}`;
  tip.classList.remove('hidden');
  const wrap = $('mapWrap').getBoundingClientRect();
  let lx = app.mouse.x + 16, ly = app.mouse.y + 16;
  if (lx + 250 > wrap.width) lx = app.mouse.x - 250;
  if (ly + 80 > wrap.height) ly = app.mouse.y - 70;
  tip.style.left = `${lx}px`; tip.style.top = `${ly}px`;
}

function cancelModes() {
  app.buildType = null; closeInspector(); refreshBuildCards(); updatePlaceTip();
}

// ---------------- inspector ----------------
const insp = $('inspector');
function closeInspector() { app.selected = null; insp.classList.add('hidden'); }
let inspLastHTML = '';
function renderInspector(force = false) {
  const s = app.s, sel = app.selected;
  if (!s || !sel) { insp.classList.add('hidden'); return; }
  let html = '';
  if (sel.kind === 'plant') {
    const p = s.plants.find((q) => q.id === sel.id);
    if (!p) { closeInspector(); return; }
    html = plantInspector(s, p);
  } else if (sel.kind === 'town') {
    const w = s.towns.find((q) => q.id === sel.id);
    if (!w) { closeInspector(); return; }
    html = townInspector(s, w);
  } else html = tileInspector(s, sel.x, sel.y);
  if (!force && html === inspLastHTML) return;
  inspLastHTML = html;
  insp.innerHTML = `<button class="x" data-act="close" aria-label="Close">×</button>${html}`;
  const ic = insp.querySelector('canvas[data-icon]');
  if (ic) {
    const g = ic.getContext('2d'); const dpr = Math.min(2, window.devicePixelRatio || 1);
    ic.width = 44 * dpr; ic.height = 44 * dpr; g.scale(dpr, dpr);
    if (ic.dataset.icon === 'town') drawTown(g, { id: sel.id, size: s.towns.find((q) => q.id === sel.id).size }, 22, 24, 44, { lit: false, dark: false });
    else drawPlant(g, { type: ic.dataset.icon, status: 'on', frac: 0.6, angle: 0.3, health: 100, chargeFrac: 0.6 }, 22, 22, 42, 0);
  }
  insp.classList.remove('hidden');
  // position next to the tile
  const c = renderer.tileCenter(sel.x, sel.y);
  const wrap = $('mapWrap').getBoundingClientRect();
  const w = 268, h = insp.offsetHeight;
  let x = c.x + c.s * 0.7, y = c.y - h / 2;
  if (x + w > wrap.width - 8) x = c.x - c.s * 0.7 - w;
  y = Math.max(8, Math.min(wrap.height - h - 8, y));
  insp.style.left = `${Math.max(8, x)}px`; insp.style.top = `${y}px`;
}
insp.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn || btn.disabled) return;
  e.preventDefault();
  const act = btn.dataset.act;
  if (act === 'close') { closeInspector(); return; }
  const s = app.s; const sel = app.selected;
  if (!s || !sel || sel.kind !== 'plant') return;
  if (act === 'demolish' && app.confirmDemolish !== sel.id) { app.confirmDemolish = sel.id; renderInspector(true); return; }
  const res = plantAction(s, sel.id, act);
  if (res.ok) { (act === 'demolish' ? sfx.click : sfx.coins)(); if (act === 'demolish') closeInspector(); } else { sfx.error(); toast(res.reason); }
  app.confirmDemolish = null;
  updateHUD(true); renderInspector(true);
});

function healthBar(h) {
  const col = h < 35 ? '#ec7c7c' : h < 60 ? '#f2c14e' : '#8fd39b';
  return `<div class="bar"><div style="width:${Math.max(0, h)}%;background:${col}"></div></div>`;
}
function plantInspector(s, p) {
  const def = PLANTS[p.type];
  const cap = capOf(p);
  const tile = tileAt(s, p.x, p.y);
  const scram = p.scramUntil > s.hour;
  const statusTxt = {
    on: scram ? `Safety shutdown (${p.scramUntil - s.hour}h left)` : p.type === 'battery' ? (p.out > 0.05 ? `Discharging ${fmt1(p.out)} MW` : p.out < -0.05 ? `Charging ${fmt1(-p.out)} MW` : 'Standing by') : `Making ${fmt1(p.out)} of ${fmt(cap)} MW`,
    off: 'Switched off (35% upkeep)', building: `${(p.level || 1) > 1 ? 'Upgrading' : 'Under construction'}: ${Math.round(p.progress * 100)}%`,
    broken: 'Broken! Needs repair', repairing: `Repairing… ${Math.max(0, p.until - s.hour)}h left`,
  }[p.status];
  const rows = [];
  rows.push(['Status', statusTxt]);
  if (p.type === 'battery') rows.push(['Stored', `${fmt(p.charge)} / ${fmt(energyOf(p))} MWh`]);
  if (p.type === 'hydro') rows.push(['Reservoir', `${Math.round(p.reservoir / reservoirMax(p) * 100)}%`]);
  const fuel = p.type === 'gas' ? def.fuel * s.gasIndex + DIFFICULTY.carbonTax(timeOf(s.hour).year) * 0.5 : p.type === 'coal' ? def.fuel + DIFFICULTY.carbonTax(timeOf(s.hour).year) : def.fuel;
  rows.push(['Running cost', `${fmt(def.upkeep * (1 + 0.5 * ((p.level || 1) - 1)))}/day${fuel ? ` + ${fuel.toFixed(2)}/MWh` : ''}`]);
  if (p.type === 'wind') rows.push(['Site wind', `×${windTerrainMult(tile).toFixed(2)}`]);
  rows.push(['Weatherproof', p.wp ? 'Yes: disaster damage −60%' : 'No']);
  const busy = p.status === 'building' || p.status === 'repairing';
  const lvl = p.level || 1;
  const notes = [];
  if (p.health < 60 && p.status !== 'broken') notes.push('Worn out: output is reduced below 60% health, and below 35% it may break down.');
  if (tile.riverside && p.type !== 'hydro') notes.push('Riverside: floods can reach it.');
  const btn = (act, label, cls, disabled, title = '') => `<button class="btn ${cls}" data-act="${act}" ${disabled ? 'disabled' : ''} title="${title}">${label}</button>`;
  return `<div class="ihead"><canvas data-icon="${p.type}"></canvas><div><b>${def.name}${lvl > 1 ? ' ' + '★'.repeat(lvl - 1) : ''}</b><small>${def.kind} · level ${lvl}</small></div></div>
    <small>Health ${Math.round(p.health)}%</small>${healthBar(p.health)}
    <div class="rows">${rows.map(([a, b]) => `<div class="r"><span>${a}</span><span>${b}</span></div>`).join('')}</div>
    ${notes.map((n) => `<p class="note">${n}</p>`).join('')}
    <div class="btns">
      ${btn('toggle', p.status === 'off' ? 'Turn on' : 'Turn off', 'mint', !(p.status === 'on' || p.status === 'off'))}
      ${btn('repair', p.health >= 100 ? 'Repair' : `Repair <small>◉${fmt(repairCost(s, p))}</small>`, 'sun', busy || p.health >= 100 || s.money < repairCost(s, p), 'Back to 100% health. Offline for 18 hours.')}
      ${btn('weatherproof', p.wp ? 'Weatherproofed' : `Weatherproof <small>◉${fmt(weatherproofCost(s, p))}</small>`, '', p.wp || s.money < weatherproofCost(s, p), 'Disaster damage −60%, permanently.')}
      ${btn('upgrade', lvl >= MAX_LEVEL ? 'Max level' : `Upgrade <small>◉${fmt(upgradeCost(s, p))}</small>`, 'pink', lvl >= MAX_LEVEL || busy || p.status === 'broken' || s.money < upgradeCost(s, p), '+50% capacity (and upkeep). Offline while it builds.')}
      ${btn('demolish', app.confirmDemolish === p.id ? 'Really demolish?' : `Demolish <small>+◉${fmt(demolishRefund(s, p))}</small>`, 'danger', false)}
    </div>`;
}
function townInspector(s, w) {
  const total = s.towns.reduce((a, t) => a + t.size, 0);
  const share = s.last ? s.last.demand * w.size / total : 0;
  const dark = renderer.darkTowns?.has(w.id);
  const smoky = s.plants.some((p) => p.type === 'coal' && p.out > 0 && Math.max(Math.abs(p.x - w.x), Math.abs(p.y - w.y)) <= 1);
  return `<div class="ihead"><canvas data-icon="town"></canvas><div><b>${w.name}</b><small>Town · ${Math.max(1, Math.round(w.size * 10) / 10)} size</small></div></div>
    <div class="rows">
      <div class="r"><span>Using now</span><span>${fmt1(share)} MW</span></div>
      <div class="r"><span>Lights</span><span style="color:${dark ? '#b54848' : '#5fb5a6'}">${dark ? 'Blackout!' : 'On'}</span></div>
      <div class="r"><span>Air</span><span>${smoky ? 'Smoky (coal next door)' : 'Fresh'}</span></div>
    </div>
    <p class="note">Towns grow every day, and new villages pop up as the seasons turn. Demand peaks in the evening, in the afternoon in summer, and twice a day in winter.</p>`;
}
function tileInspector(s, x, y) {
  const tile = tileAt(s, x, y);
  const lines = [];
  if (tile.t === 'river') lines.push('River: only Splashy Dams can be built here.');
  else if (tile.t === 'sea') lines.push('The sea: nothing can be built here, but plants on the coast catch extra wind.');
  else {
    if (tile.t === 'hill') lines.push('Hills: wind turbines get ×1.3.');
    if (tile.coast) lines.push('Coast: wind turbines get ×1.2.');
    if (tile.t === 'forest') lines.push(`Forest: building here clears it (+◉${fmt(TERRAIN.forest.clearCost * inflation(s))}, −2 happiness). Wildfires start in forests.`);
    if (tile.riverside) lines.push('Riverside: floods can damage plants here.');
    const water = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([dx, dy]) => ['river', 'sea'].includes(tileAt(s, x + dx, y + dy)?.t));
    if (water) lines.push('Next to water: Atom Bun (nuclear) can be cooled here.');
    if (!lines.length) lines.push('Open meadow: good for anything except dams.');
  }
  return `<div class="ihead"><div><b>${TERRAIN[tile.t].name}</b><small>Tile ${x + 1}, ${y + 1}</small></div></div>${lines.map((l) => `<p class="note">${l}</p>`).join('')}<p class="note">Pick a building on the left to build here.</p>`;
}

// ---------------- HUD ----------------
let seasonIconSeason = -1;
function updateHUD(force = false) {
  const s = app.s; if (!s) return;
  const now = performance.now();
  if (!force && now - app.lastHudAt < 200) return;
  app.lastHudAt = now;
  const t = timeOf(s.hour);
  $('dateText').textContent = `Year ${t.year + 1} · ${t.seasonName} · Day ${t.dos + 1} · ${String(t.hod).padStart(2, '0')}:00`;
  if (seasonIconSeason !== t.season) {
    seasonIconSeason = t.season;
    const c = $('seasonIcon'); const g = c.getContext('2d'); g.clearRect(0, 0, 44, 44); drawSeasonIcon(g, t.season, 22, 22, 40);
  }
  const night = t.hod < 6 || t.hod >= 20;
  drawWeatherIcon($('weatherIcon').getContext('2d'), s.weather.cloud, s.weather.wind, night, 44);
  $('weatherText').textContent = `${s.weather.cloud > 0.65 ? 'Cloudy' : s.weather.cloud > 0.3 ? 'Some clouds' : night ? 'Clear' : 'Sunny'} · ${s.weather.wind > 0.9 ? 'gusty' : s.weather.wind > 0.5 ? 'breezy' : s.weather.wind > 0.25 ? 'light wind' : 'calm'}`;
  $('moneyText').textContent = fmt(s.money);
  $('moneyChip').classList.toggle('debt', s.money < 0);
  const day = app.netHist.reduce((a, b) => a + b, 0) * (24 / Math.max(1, app.netHist.length));
  $('incomeText').textContent = app.netHist.length ? `${day >= 0 ? '+' : ''}${fmt(day)}/day` : '';
  $('incomeText').style.color = day >= 0 ? '#5fb5a6' : '#ec7c7c';
  const h = s.happiness;
  $('happyBar').style.width = `${h}%`;
  $('happyBar').style.backgroundPosition = '0 0';
  $('happyText').textContent = Math.round(h);
  const face = $('happyFace');
  face.className = `face ${h < 30 ? 'sad' : h < 55 ? 'meh' : ''}`; if (!face.firstChild) face.appendChild(document.createElement('i'));
  const dh = s.last?.dh ?? 0;
  $('happyTrend').textContent = dh > 0.02 ? '▲' : dh < -0.3 ? '▼▼' : dh < -0.02 ? '▼' : '';
  $('happyTrend').className = dh > 0.02 ? 'up' : dh < -0.02 ? 'down' : '';
  $('scoreText').textContent = fmt(scoreOf(s).total);

  // right now
  const L = s.last;
  if (L) {
    $('nowDemand').textContent = fmt(L.demand);
    $('nowSupply').textContent = fmt(L.delivered);
    $('nowSupply').classList.toggle('short', L.short > 0.05);
    const flags = [];
    if (L.short > L.demand * 0.005) flags.push(['bad', `Blackout: ${fmt1(L.short)} MW short`]);
    if (L.src.import > 0.05) flags.push(['warn', `Importing ${fmt1(L.src.import)} MW`]);
    if (L.wasted > Math.max(1, L.demand * 0.05)) flags.push(['warn', `${fmt1(L.wasted)} MW going spare`]);
    for (const e of s.events.active) flags.push(['bad', EVENTS[e.type].name]);
    if (!flags.length) flags.push(['', 'All lights on ✓']);
    $('nowFlags').innerHTML = flags.map(([k, txt]) => `<span class="flag ${k}">${txt}</span>`).join('');
    const y = t.year;
    const smokeLbl = L.smog > 0.6 ? 'High' : L.smog > 0.3 ? 'Medium' : L.smog > 0.05 ? 'Low' : 'None';
    const rows = [
      ['Smoke', `${smokeLbl}`, 'Share of power from coal (and half-counted gas). Smoke slowly lowers happiness, and people mind it more each year.'],
      L.battery !== null ? ['Batteries', `${Math.round(L.battery * 100)}%`, 'Average charge across your batteries.'] : null,
      L.reservoir !== null ? ['Reservoirs', `${Math.round(L.reservoir * 100)}%`, 'Water stored behind your dams.'] : null,
      ['Gas price', `×${s.gasIndex.toFixed(2)}`, 'Gas fuel cost multiplier. It drifts over time, and shocks and cold snaps push it up.'],
      ['Carbon tax', `${DIFFICULTY.carbonTax(y).toFixed(2)}/MWh`, 'Extra cost per MWh of coal (half for gas). Starts in Year 2 and rises every year.'],
      ['Reliable capacity', `${fmt(firmCapacity(s))} MW`, 'Capacity you can count on at the evening peak: everything except solar, with wind counted at 20%. Broken, switched-off and unfinished plants are left out.'],
    ].filter(Boolean);
    $('statusRows').innerHTML = rows.map(([a, b, tip]) => `<div class="r" data-tip="${tip}"><span>${a}</span><span>${b}</span></div>`).join('');
  }
  $('importToggle').checked = !!s.flags.importOn;

  // outlook
  const firm = firmCapacity(s, true);
  const rowsO = [];
  for (let k = 0; k < 4; k++) {
    const seasonIdx = (t.season + k) % 4;
    const mid = k === 0 ? Math.max(0.5, DAYS_PER_SEASON / 2 - t.dos) : (DAYS_PER_SEASON - t.dos) + (k - 1) * DAYS_PER_SEASON + DAYS_PER_SEASON / 2;
    const peak = estimatePeak(s, mid);
    rowsO.push({ name: SEASONS[seasonIdx], peak, cur: k === 0 });
  }
  const maxV = Math.max(firm, ...rowsO.map((r) => r.peak)) * 1.12;
  $('outlook').innerHTML = rowsO.map((r) => {
    const ok = firm >= r.peak;
    return `<div class="ol ${r.cur ? 'cur' : ''}" data-tip="${r.name}: expected peak ≈ ${fmt(r.peak)} MW without disasters. Your reliable capacity, including plants under construction, is ${fmt(firm)} MW."><span>${r.name}${r.cur ? ' (now)' : ''}</span>
      <div class="bars"><div class="cap" style="width:${firm / maxV * 100}%;background:${ok ? '#bfe6da' : '#f8c9c9'}"></div><div class="peak" style="left:${r.peak / maxV * 100}%"></div></div>
      <span class="${ok ? 'ok' : 'no'}">${ok ? '✓' : '−' + fmt(r.peak - firm)}</span></div>`;
  }).join('') + '<div class="muted" style="margin-top:4px">Bar: reliable MW · line: expected peak</div>';

  // forecast
  const fc = [];
  for (const e of s.events.active) fc.push({ e, active: true });
  for (const e of s.events.scheduled) if (EVENTS[e.type].warn) fc.push({ e, active: false });
  const fcHTML = fc.length ? fc.map(({ e, active }) => {
    const def = EVENTS[e.type];
    const when = active ? `ends in ${fmtHours(e.end - s.hour)} · you chose: ${def.choices.find((c) => c.id === e.choice)?.label || ''}` : `in ${fmtHours(e.start - s.hour)}${e.region ? ' · see map circle' : ''}`;
    return `<div class="fc ${active ? 'active' : ''}"><canvas data-ev="${e.type}" width="60" height="60"></canvas><div><b>${def.name}${active ? ' (now!)' : ''}</b><small>${when}</small><div class="muted">${def.effect}</div></div></div>`;
  }).join('') : '<div class="muted">Clear skies ahead. Disasters are usually announced about 2 days in advance (earthquakes give no warning).</div>';
  if ($('forecast').dataset.html !== fcHTML) {
    $('forecast').dataset.html = fcHTML; $('forecast').innerHTML = fcHTML;
    for (const c of $('forecast').querySelectorAll('canvas[data-ev]')) drawEventIcon(c.getContext('2d'), c.dataset.ev, 30, 30, 50, 0);
  }

  // news
  if (s.log.length !== app.lastLogLen || force) {
    app.lastLogLen = s.log.length;
    $('news').innerHTML = s.log.slice(-40).reverse().map((l) => {
      const lt = timeOf(l.hour);
      return `<li class="${l.kind}"><small>Y${lt.year + 1} ${lt.seasonName} D${lt.dos + 1} ${String(lt.hod).padStart(2, '0')}:00</small>${l.text}</li>`;
    }).join('');
  }
  refreshBuildCards();
  renderInspector();
}
function fmtHours(h) { return h >= 24 ? `${(h / 24).toFixed(1)} days` : `${Math.max(1, Math.round(h))}h`; }

function buildLegend() {
  $('legend').innerHTML = SOURCE_ORDER.map((k) => `<span><i style="background:${SOURCE_COLORS[k]}"></i>${SOURCE_LABELS[k]}</span>`).join('') + '<span><i class="line"></i>Demand</span><span><i class="short"></i>Shortfall</span>';
}

$('importToggle').addEventListener('change', (e) => {
  if (!app.s) return;
  app.s.flags.importOn = e.target.checked;
  sfx.click();
  toast(e.target.checked ? `Emergency imports ON: up to 20% of demand at ◉${(IMPORT_PRICE * inflation(app.s)).toFixed(1)}/MWh.` : 'Emergency imports off.');
});

// ---------------- tooltips & toasts ----------------
const tipEl = $('tooltip');
function showTip(target, html) {
  tipEl.innerHTML = html; tipEl.classList.remove('hidden');
  const r = target.getBoundingClientRect();
  const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
  let x = r.right + 10, y = r.top;
  if (x + tw > innerWidth - 8) x = r.left - tw - 10;
  if (x < 8) { x = Math.min(innerWidth - tw - 8, Math.max(8, r.left)); y = r.bottom + 8; }
  if (y + th > innerHeight - 8) y = Math.max(8, innerHeight - th - 8);
  tipEl.style.left = `${x}px`; tipEl.style.top = `${y}px`;
}
function hideTip() { tipEl.classList.add('hidden'); }
document.addEventListener('mouseover', (e) => {
  const el = e.target.closest?.('[data-tip]');
  if (el) showTip(el, el.dataset.tip);
});
document.addEventListener('mouseout', (e) => {
  const el = e.target.closest?.('[data-tip]');
  if (el && !el.contains(e.relatedTarget)) hideTip();
});
let toastTimer = 0;
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

// ---------------- speed / pause ----------------
function setSpeed(n) { app.speed = n; app.paused = false; syncSpeed(); }
function togglePause() { if (!app.s || app.s.gameOver) return; app.paused = !app.paused; syncSpeed(); }
function syncSpeed() {
  for (const b of document.querySelectorAll('.speed [data-speed]')) b.classList.toggle('on', !app.paused && Number(b.dataset.speed) === app.speed);
  $('btnPause').classList.toggle('on', app.paused);
  $('pausedBadge').classList.toggle('hidden', !app.paused || !app.s || !!app.modal);
}
for (const b of document.querySelectorAll('.speed [data-speed]')) b.addEventListener('click', () => { sfx.click(); setSpeed(Number(b.dataset.speed)); });
$('btnPause').addEventListener('click', () => { sfx.click(); togglePause(); });

document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (app.modal) { if (e.key === 'Escape' && app.modal.dismissible) closeModal(); return; }
  if (!app.s) return;
  if (e.key === ' ') { e.preventDefault(); togglePause(); }
  else if (e.key === 'Escape') cancelModes();
  else if (e.key === 'f' || e.key === 'F') setSpeed(app.speed === 1 ? 2 : app.speed === 2 ? 4 : 1);
  else if (/^[1-7]$/.test(e.key)) selectBuild(PLANT_ORDER[Number(e.key) - 1]);
});

// ---------------- modals ----------------
function openModal(html, { dismissible = true, onMount, wide = false, cls = '' } = {}) {
  const m = $('modal');
  m.className = `modal card ${cls}`;
  m.style.width = wide ? 'min(680px, 94vw)' : '';
  m.innerHTML = html;
  $('modalLayer').classList.remove('hidden');
  app.modal = { dismissible };
  hideTip();
  onMount?.(m);
  syncSpeed();
}
function closeModal() {
  $('modalLayer').classList.add('hidden'); app.modal = null; cancelAnimationFrame(app.titleAnim); app.titleAnim = null; syncSpeed();
}
$('modalLayer').addEventListener('click', (e) => { if (e.target === $('modalLayer') && app.modal?.dismissible) closeModal(); });

function showTitle() {
  app.s = null; app.paused = true;
  const save = hasSave();
  const scores = loadScores();
  openModal(`<div style="text-align:center"><canvas id="titleCanvas"></canvas>
      <h1>Kilowatt Valley</h1>
      <p class="tag">Keep the lights on in a cozy little valley, season after season.</p>
      <div class="btncol">
        ${save ? `<button class="btn pink big" id="tContinue">Continue <small>(${saveLabel(save)})</small></button>` : ''}
        <button class="btn ${save ? 'mint' : 'pink'} big" id="tNew">New game</button>
        <button class="btn" id="tImport">Import a save file</button>
        <button class="btn" id="tHelp">How to play</button>
      </div>
      ${scores.length ? `<h3 style="justify-content:center;margin-top:16px">Best scores</h3>${scoreTable(scores)}` : ''}
    </div>`, {
    dismissible: false, cls: 'title-screen',
    onMount: (m) => {
      m.querySelector('#tNew').onclick = () => { sfx.click(); startNew(); };
      m.querySelector('#tContinue')?.addEventListener('click', () => { sfx.click(); startLoaded(save, 'Welcome back!'); });
      m.querySelector('#tImport').onclick = () => $('importFile').click();
      m.querySelector('#tHelp').onclick = () => showHelp(true);
      animateTitle(m.querySelector('#titleCanvas'));
    },
  });
}
function animateTitle(c) {
  const g = c.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const draw = (now) => {
    const r = c.getBoundingClientRect();
    if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = r.width, H = r.height;
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#d9efff'); sky.addColorStop(1, '#fff4e3');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = '#c4e8a8'; g.beginPath(); g.ellipse(W * 0.3, H * 1.05, W * 0.5, H * 0.45, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#b2dc9b'; g.beginPath(); g.ellipse(W * 0.8, H * 1.1, W * 0.45, H * 0.5, 0, 0, Math.PI * 2); g.fill();
    const types = ['solar', 'wind', 'coal', 'hydro', 'battery', 'gas', 'nuclear'];
    const step = W / (types.length + 1);
    types.forEach((ty, i) => drawPlant(g, { type: ty, status: 'on', frac: 0.8, angle: now / 400 + i, health: 100, chargeFrac: 0.5 + 0.4 * Math.sin(now / 900) }, step * (i + 1), H * 0.62 + Math.sin(now / 500 + i) * 3, Math.min(86, step * 0.95), now));
    app.titleAnim = requestAnimationFrame(draw);
  };
  app.titleAnim = requestAnimationFrame(draw);
}
function scoreTable(list, highlightId) {
  return `<table class="scores"><tr><th>#</th><th>Score</th><th>Lasted</th><th>Power</th><th>Ended by</th><th>Date</th></tr>${list.map((e, i) => `<tr class="${e.id === highlightId ? 'me' : ''}"><td>${i + 1}</td><td class="num">${fmt(e.score)}</td><td>${e.lasted}</td><td class="num">${fmt(e.mwh)} MWh</td><td>${e.reason === 'bankrupt' ? 'Bankrupt' : 'Voted out'}</td><td>${e.date}</td></tr>`).join('')}</table>`;
}

function showHelp(fromTitle = false) {
  openModal(`<div class="help"><h2>How to play</h2>
    <p>You run the power grid of a little valley. Every hour the towns want a certain amount of electricity (the <b>dark line</b> on the chart), and your power plants supply it (the <b>colored areas</b>). Keep supply at or above demand.</p>
    <h3>The basics</h3><ul>
      <li><b>Build</b>: pick a plant on the left, then click a tile. Hover a card to see its strengths and weaknesses.</li>
      <li><b>Click</b> any plant to switch it off or on, repair it, weatherproof it, upgrade it (+50% capacity), or demolish it.</li>
      <li>Power is sent automatically: wind and sun first, then nuclear and coal (which ramp slowly), then dams, batteries and gas.</li>
      <li>Towns pay <b>1 coin per MWh</b>. Fuel and upkeep cost money, so spare plants that sit idle cost you.</li>
    </ul>
    <h3>Things to learn</h3><ul>
      <li><b>Daily rhythm</b>: demand is low at night and peaks in the evening (in the afternoon in summer, twice a day in winter). Solar makes nothing at night.</li>
      <li><b>Seasons</b>: winter is the hungriest season and summer is next. The <b>Outlook</b> panel compares each season's expected peak with your reliable capacity.</li>
      <li><b>Disasters</b> are forecast about 2 days ahead, and storms and fires show a circle on the map. Weatherproof plants in the danger zone, build spare capacity, and choose a response when they hit.</li>
      <li><b>Happiness</b> falls fast during blackouts and slowly from coal smoke. People care more every year. At zero you're voted out, and deep debt bankrupts you.</li>
      <li><b>It gets harder</b>: towns grow faster, disasters get stronger and more frequent, and costs and carbon tax rise. Every valley falls eventually. How long can you last?</li>
    </ul>
    <h3>Score</h3><p>1 point per 10 MWh delivered, plus 25 per day survived, plus a bonus of up to 20% if fewer than 10% of MWh went undelivered.</p>
    <h3>Controls</h3><p><b>Space</b> pause · <b>F</b> change speed · <b>1–7</b> pick a building · <b>Esc</b> or right-click to cancel · <b>Shift</b>+click to build several. The game autosaves every in-game day. Use the menu (☰) to save, export or import.</p>
    <div class="row-end"><button class="btn pink" id="hClose">${fromTitle ? 'Back' : 'Back to the valley'}</button></div></div>`,
  { dismissible: !fromTitle, wide: true, onMount: (m) => { m.querySelector('#hClose').onclick = () => (fromTitle ? showTitle() : closeModal()); } });
}

function showMenu() {
  if (!app.s) return;
  openModal(`<h2>Menu</h2><p class="muted">${saveLabel(app.s)} · Seed ${app.s.startSeed}</p>
    <div class="menu-grid">
      <button class="btn mint big" id="mResume">Resume</button>
      <button class="btn big" id="mSave">Save now</button>
      <button class="btn big" id="mExport">Export save file</button>
      <button class="btn big" id="mImport">Import save file</button>
      <button class="btn big" id="mSound">Sound: ${app.settings.sound ? 'on' : 'off'}</button>
      <button class="btn big" id="mTips">Coach tips: ${app.settings.tips ? 'on' : 'off'}</button>
      <button class="btn big" id="mHelp">How to play</button>
      <button class="btn danger big" id="mQuit">Save &amp; quit to title</button>
    </div>`, {
    onMount: (m) => {
      m.querySelector('#mResume').onclick = closeModal;
      m.querySelector('#mSave').onclick = () => { doSave(true); closeModal(); };
      m.querySelector('#mExport').onclick = () => { const name = exportSave(app.s); toast(`Exported ${name}`); };
      m.querySelector('#mImport').onclick = () => $('importFile').click();
      m.querySelector('#mSound').onclick = (e) => { app.settings.sound = !app.settings.sound; setSound(app.settings.sound); saveSettings(app.settings); e.target.textContent = `Sound: ${app.settings.sound ? 'on' : 'off'}`; };
      m.querySelector('#mTips').onclick = (e) => { app.settings.tips = !app.settings.tips; saveSettings(app.settings); e.target.textContent = `Coach tips: ${app.settings.tips ? 'on' : 'off'}`; if (!app.settings.tips) hideCoach(); };
      m.querySelector('#mHelp').onclick = () => showHelp(false);
      m.querySelector('#mQuit').onclick = () => { doSave(false); closeModal(); hideCoach(); closeInspector(); showTitle(); };
    },
  });
}
$('btnMenu').addEventListener('click', () => { sfx.click(); showMenu(); });
$('btnHelp').addEventListener('click', () => { sfx.click(); app.s ? showHelp(false) : showHelp(true); });

$('importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const s = await readImportFile(file);
    if (s.gameOver) throw new Error('That save is from a finished game.');
    closeModal();
    startLoaded(s, `Imported ${saveLabel(s)}.`);
    doSave(false);
  } catch (err) { sfx.error(); toast(`Import failed: ${err.message}`); }
});

function showEvent() {
  const s = app.s, ev = s.pendingDecision;
  const def = EVENTS[ev.type];
  sfx.alert();
  const sev = ev.sev > 1.01 ? ` <small>(strength ×${ev.sev.toFixed(2)})</small>` : '';
  openModal(`<div class="evhead"><canvas id="evIcon"></canvas><div><h2>${def.name}!${sev}</h2><span class="effect">${def.effect}</span></div></div>
    <p>${def.desc}</p><p class="muted">What will you do? You have ◉ ${fmt(s.money)}.</p>
    <div class="choices">${def.choices.map((c) => {
      const cost = choiceCost(s, c);
      return `<button class="choice" data-choice="${c.id}" ${cost > s.money ? 'disabled' : ''}><div><b>${c.label}</b><span>${c.desc}</span></div><div class="price">${cost ? '◉ ' + fmt(cost) : c.happiness ? `${c.happiness} ☺` : 'Free'}</div></button>`;
    }).join('')}</div>`, {
    dismissible: false,
    onMount: (m) => {
      const c = m.querySelector('#evIcon'); const dpr = Math.min(2, devicePixelRatio || 1); c.width = 72 * dpr; c.height = 72 * dpr;
      const g = c.getContext('2d'); g.scale(dpr, dpr); drawEventIcon(g, ev.type, 36, 36, 62, 0);
      for (const b of m.querySelectorAll('[data-choice]')) b.onclick = () => {
        const res = resolveEvent(s, b.dataset.choice);
        closeModal();
        if (ev.type === 'quake') renderer.shakeUntil = performance.now() + 1300;
        if (res.hits?.length) toast(`${res.hits.length} plant${res.hits.length > 1 ? 's' : ''} damaged. Click them to repair.`);
        updateHUD(true);
      };
    },
  });
}

function showGameOver() {
  const s = app.s;
  const sc = scoreOf(s);
  sfx.gameover();
  const t = timeOf(s.hour);
  const lasted = `${t.year ? `${t.year}y ` : ''}${SEASONS[t.season].slice(0, 3)} d${t.dos + 1}`;
  let rec = { list: loadScores(), id: null, rank: 0 };
  if (!s.flags.scoreRecorded) {
    s.flags.scoreRecorded = true;
    rec = recordScore({ score: sc.total, lasted: `${(s.hour / 24).toFixed(0)} days (Y${t.year + 1} ${SEASONS[t.season]})`, mwh: s.stats.delivered, reason: s.gameOver.reason, date: new Date().toLocaleDateString() });
  }
  clearSave();
  openModal(`<h2>${s.gameOver.reason === 'bankrupt' ? 'Out of money!' : 'The valley voted you out'}</h2>
    <p>${s.gameOver.text}</p>
    <div class="breakdown">
      <div class="rows">
        <div class="r"><span>Lasted</span><span>${fmt1(sc.days)} days (Year ${t.year + 1}, ${t.seasonName})</span></div>
        <div class="r"><span>Power delivered</span><span>${fmt(s.stats.delivered)} MWh → ${fmt(sc.energy)} pts</span></div>
        <div class="r"><span>Days survived</span><span>${fmt(sc.survival)} pts</span></div>
        <div class="r"><span>Reliability ${(sc.reliability * 100).toFixed(1)}%</span><span>+${fmt(sc.bonus)} pts</span></div>
        <div class="r"><span>Blackout hours · disasters weathered</span><span>${fmt(s.stats.blackoutHours)} · ${s.stats.disasters}</span></div>
        <div class="r"><span>Peak demand served</span><span>${fmt(s.stats.peak)} MW</span></div>
      </div>
      <div style="text-align:center;margin-top:6px">Final score <div class="total">★ ${fmt(sc.total)}</div>${rec.rank ? `<small>#${rec.rank} on your best-scores list!</small>` : ''}</div>
    </div>
    <h3>Best scores</h3>${scoreTable(rec.list, rec.id)}
    <div class="row-end"><button class="btn" id="goTitle">Title screen</button><button class="btn pink big" id="goNew">Play again</button></div>`, {
    dismissible: false, wide: true,
    onMount: (m) => { m.querySelector('#goNew').onclick = () => startNew(); m.querySelector('#goTitle').onclick = () => showTitle(); },
  });
  void lasted;
}

// ---------------- coach ----------------
const TIPS = [
  { id: 'welcome', when: () => true, pause: true, text: "Hi, I'm Watt! I'll help you keep the valley's lights on. The little houses are towns that need power. Your coal plant, <b>Old Smoky</b>, is already running. On the chart below, the dark line is demand and the colors are your supply." },
  { id: 'build', when: (s) => s.flags.tips?.welcome, done: (s) => s.stats.built > 0, text: "Demand peaks every evening, and Old Smoky can only ramp up slowly. Try building a <b>Puffer</b> (gas), which switches on instantly. Pick it on the left, then click a meadow tile. Hover any card to compare plants." },
  { id: 'outlook', when: (s) => s.stats.built > 0, text: 'Nice! Construction takes a couple of days. Keep an eye on <b>Outlook</b> (right): summer and winter bring bigger peaks, and towns keep growing. Keep the bars ahead of the lines!' },
  { id: 'forecast', when: (s) => s.events.scheduled.some((e) => EVENTS[e.type].warn), text: "A disaster is in the <b>Forecast</b>! You'll get to choose a response when it hits. To prepare, click plants in the danger circle and <b>Weatherproof</b> them, or build some spare capacity." },
  { id: 'blackout', when: (s) => s.last && s.last.short > s.last.demand * 0.01, text: 'Uh oh, <b>blackout</b>! Happiness drops quickly while towns are dark. Build more capacity (gas and batteries are good for peaks), or switch on <b>Emergency imports</b> as a pricey safety net.' },
  { id: 'damaged', when: (s) => s.plants.some((p) => p.health < 60 && p.status !== 'building'), text: 'One of your plants is damaged or worn (see its health bar). Damaged plants make less power and can break down. Click it and choose <b>Repair</b>. It goes offline for 18 hours, so do it when you have spare capacity.' },
  { id: 'summer', when: (s) => timeOf(s.hour).season === 1, text: "Summer! Air conditioners push the peak into the afternoon, which is great timing for <b>solar</b>. Watch out for heatwaves and droughts." },
  { id: 'autumn', when: (s) => timeOf(s.hour).season === 2, text: "Autumn: winds pick up and storms brew. <b>Winter</b> is next, with the biggest demand of the year and weak sun. Check the Outlook and get ready now!" },
  { id: 'year2', when: (s) => timeOf(s.hour).year >= 1, text: "Year 2! <b>Atom Bun</b> (nuclear) is unlocked: huge and clean, but very pricey and slow to change output. Carbon tax has started, and smoke bothers people more each year. Time to think about cleaner power?" },
  { id: 'debt', when: (s) => s.money < 0, text: "You're in <b>debt</b>. Idle plants still cost upkeep, so consider switching off ones you don't need, or demolishing old ones. If the debt gets too deep, the bank shuts you down." },
  { id: 'upgrade', when: (s) => timeOf(s.hour).year >= 2 || s.plants.length >= 18, text: 'Running out of room? Click a plant and <b>Upgrade</b> it for +50% capacity on the same tile (up to level 3).' },
];
let coachTip = null, coachShownAt = 0;
function checkCoach() {
  const s = app.s;
  if (!s || !app.settings.tips || app.modal) return;
  s.flags.tips ||= {};
  if (coachTip) {
    const stale = !coachTip.pause && !coachTip.done && s.hour - coachShownAt > 60; // unanswered tips retire after ~2.5 days
    if (coachTip.done?.(s) || stale) { s.flags.tips[coachTip.id] = true; hideCoach(); } else return;
  }
  const next = TIPS.find((tp) => !s.flags.tips[tp.id] && tp.when(s) && !(tp.done && tp.done(s)));
  if (next) showCoach(next);
}
function showCoach(tp) {
  coachTip = tp; coachShownAt = app.s.hour;
  $('coachText').innerHTML = tp.text;
  $('coach').classList.remove('hidden');
  const w = $('coach').querySelector('.watt'); if (!w.firstChild) w.innerHTML = '<i></i><i></i><b></b><em></em><em></em>';
  if (tp.pause) { app.paused = true; syncSpeed(); }
}
function hideCoach() { coachTip = null; $('coach').classList.add('hidden'); }
$('coachNext').addEventListener('click', () => {
  if (!coachTip || !app.s) return;
  app.s.flags.tips[coachTip.id] = true;
  const wasPause = coachTip.pause;
  hideCoach(); sfx.click();
  if (wasPause) setSpeed(1);
  checkCoach();
});
$('coachMute').addEventListener('click', () => {
  app.settings.tips = false; saveSettings(app.settings);
  const wasPause = coachTip?.pause; hideCoach();
  if (wasPause) setSpeed(1);
  toast('Tips hidden. You can turn them back on in the menu.');
});

// ---------------- game lifecycle ----------------
function attach(s) {
  app.s = s; app.acc = 0; app.netHist = []; app.lastLogLen = 0; app.buildType = null; app.selected = null;
  insp.classList.add('hidden'); hideCoach();
  inspLastHTML = '';
  $('forecast').dataset.html = '';
  seasonIconSeason = -1;
  renderer.resize();
  updateHUD(true);
}
function startNew() {
  closeModal();
  const s = newGame();
  attach(s);
  app.paused = true; syncSpeed();
  doSave(false);
  checkCoach();
  if (!app.settings.tips) setSpeed(1);
}
function startLoaded(s, msg) {
  closeModal();
  attach(s);
  app.paused = true; syncSpeed();
  toast(`${msg} Press Space or ▶ to continue.`);
  if (s.pendingDecision) showEvent();
}
function doSave(announce) {
  if (!app.s || app.s.gameOver) return;
  const ok = saveGame(app.s);
  if (announce) toast(ok ? 'Game saved ✓' : 'Could not save (storage blocked?)');
}

function onHour() {
  const s = app.s, L = s.last;
  if (L) {
    app.netHist.push(L.revenue - L.fuel - L.upkeep - L.importCost);
    if (app.netHist.length > 24) app.netHist.shift();
    const shortNow = L.short > L.demand * 0.01;
    if (shortNow && !app.lastShort) sfx.blackout();
    app.lastShort = shortNow;
  }
  // sounds for new log entries
  if (s.log.length) {
    const fresh = s.log.filter((l) => l.hour === s.hour - 1 || l.hour === s.hour);
    if (fresh.some((l) => /finished and online|repaired/.test(l.text))) sfx.done();
    else if (fresh.some((l) => /^Forecast|broke down/.test(l.text))) sfx.alert();
  }
  if (timeOf(s.hour).hod === 0) doSave(false);
  checkCoach();
}

// ---------------- main loop ----------------
let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(250, now - lastFrame); lastFrame = now;
  const s = app.s;
  if (s && !s.gameOver && !app.paused && !app.modal) {
    app.acc += dt * app.speed;
    let guard = 0;
    while (app.acc >= MS_PER_HOUR && guard++ < 16) {
      app.acc -= MS_PER_HOUR;
      tick(s);
      if (s.pendingDecision) { app.acc = 0; updateHUD(true); showEvent(); break; }
      onHour();
      if (s.gameOver) { updateHUD(true); showGameOver(); break; }
    }
  }
  if (s) {
    renderer.draw(s, now, { hover: app.hover, buildType: app.buildType, selected: app.selected, canBuild: app.buildType && app.hover ? canBuild(s, app.buildType, app.hover.x, app.hover.y) : null, frac: app.paused ? 0 : app.acc / MS_PER_HOUR });
    if (now - (app.lastChart || 0) > 120) { drawChart($('chart'), s); app.lastChart = now; }
    updateHUD();
  }
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => { renderer.resize(); if (app.s) { drawChart($('chart'), app.s); renderInspector(true); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) doSave(false); });
window.addEventListener('beforeunload', () => doSave(false));

buildCards();
buildLegend();
syncSpeed();
showTitle();
requestAnimationFrame(frame);
void GRID_W; void GRID_H; void healthFactor; void debtLimit;
