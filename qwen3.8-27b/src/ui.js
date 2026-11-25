import { PLANTS, BUILD_ORDER, PLOTS, SELL_REFUND } from "./constants.js";
import {
  dayOf, yearOf, seasonOf, scoreOf, canBuild, forecastDays,
  activeEvent, eventChipLabel,
} from "./game.js";
import { drawPlantIcon, drawWeatherIcon, plotRect } from "./render.js";
import { fmtMoney, fmtMWh } from "./util.js";
import { hasSave, exportSave, loadBest } from "./save.js";

const $ = (sel) => document.querySelector(sel);

export const ui = {
  s: null, // current game state
  paused: false,
  screen: "menu",
  hover: -1,
  best: [],
  // callbacks wired by main.js
  onBuild: () => {},
  onSell: () => {},
  onPause: () => {},
  onQuit: () => {},
  onNewGame: () => {},
  onContinue: () => {},
  onExport: () => {},
  onImportFile: () => {},
};

const overlayShown = () => $("#overlay").classList.contains("show");
function setMain(visible) {
  for (const sel of ["#hud", "#forecast", "#buildbar"]) $(sel).hidden = !visible;
}

// ---------- toasts ----------

export function toast(msg, kind = "info") {
  const el = $("#toasts");
  const div = document.createElement("div");
  div.className = `toast ${kind}`;
  div.textContent = msg;
  el.appendChild(div);
  while (el.children.length > 5) el.firstElementChild.remove();
  setTimeout(() => {
    div.classList.add("out");
    setTimeout(() => div.remove(), 400);
  }, 4000);
}

// ---------- HUD ----------

export function updateHUD() {
  const s = ui.s;
  if (!s) return;
  const d = dayOf(s);
  $("#chip-date").textContent = `Year ${yearOf(d)} · ${seasonOf(d)}`;
  $("#chip-funds").textContent = fmtMoney(s.funds);
  $("#chip-mwh").textContent = fmtMWh(s.mwh);
  const stabFill = $("#stabfill");
  stabFill.style.width = `${Math.max(0, Math.min(100, s.stability))}%`;
  stabFill.style.background =
    s.stability > 50 ? "var(--green)" : s.stability > 25 ? "var(--gold)" : "var(--red)";
  $("#stabval").textContent = `${Math.round(s.stability)}%`;
  $("#chip-score").textContent = `score ${scoreOf(s)}`;

  const ev = activeEvent(s, d);
  const chipEv = $("#chip-event");
  if (ev) {
    chipEv.hidden = false;
    chipEv.textContent = eventChipLabel(ev);
  } else {
    chipEv.hidden = true;
  }

  const last = s.last;
  const demand = last ? last.demand : 0;
  const delivered = last ? last.delivered : 0;
  const short = demand > 0 && delivered < demand * 0.98;
  const supfill = $("#supfill");
  supfill.style.width = `${demand > 0 ? Math.min(100, (delivered / demand) * 100) : 100}%`;
  supfill.classList.toggle("short", short);
  $("#supval").textContent = `${Math.round(delivered)} / ${Math.round(demand)} MW`;
  $("#supval").className = `pval${short ? " warn" : ""}`;

  const cap = s.plants.reduce(
    (a, p) => a + (p.type === "battery" ? PLANTS.battery.cap : PLANTS[p.type].cap), 0);
  const demPct = cap > 0 ? Math.min(100, (demand / cap) * 100) : 100;
  $("#demfill").style.width = `${demPct}%`;
  $("#demval").textContent = `${Math.round(demand)} MW`;
  $("#demval").className = `pval${demPct > 88 ? " warn" : ""}`;
  $("#chip-pause").textContent = ui.paused ? "▶" : "⏸";
}

// ---------- forecast ----------

function eventKind(label) {
  if (label.startsWith("cold")) return " cold";
  if (label.startsWith("storm")) return " storm";
  if (label.startsWith("fuel")) return " fuel";
  if (label.startsWith("smog")) return " smog";
  return "";
}

export function updateForecast() {
  const s = ui.s;
  if (!s) return;
  const wrap = $("#forecast");
  wrap.innerHTML = "";
  const title = document.createElement("div");
  title.className = "forecast-title";
  title.textContent = "forecast";
  wrap.appendChild(title);
  for (const [i, f] of forecastDays(s, 4).entries()) {
    const cell = document.createElement("div");
    cell.className = "fday" + (i === 0 ? " today" : "");
    const cv = document.createElement("canvas");
    cv.width = 24;
    cv.height = 24;
    drawWeatherIcon(cv.getContext("2d"), f.weather, 24, s.t);
    cell.appendChild(cv);
    const dt = document.createElement("div");
    dt.className = "fdate";
    dt.textContent = i === 0 ? "today" : f.label;
    cell.appendChild(dt);
    const dm = document.createElement("div");
    dm.className = "fdemand";
    dm.textContent = `~${Math.round(f.avg)} MW`;
    cell.appendChild(dm);
    if (f.eventLabel) {
      const ev = document.createElement("div");
      ev.className = `fev${eventKind(f.eventLabel)}`;
      ev.textContent = f.eventLabel;
      cell.appendChild(ev);
    }
    wrap.appendChild(cell);
  }
}

// ---------- build bar ----------

export function updateBars() {
  const s = ui.s;
  if (!s) return;
  const bar = $("#buildbar");
  if (!bar._built) {
    bar._built = true;
    const info = bar.querySelector("#buildinfo");
    BUILD_ORDER.forEach((type, i) => {
      const def = PLANTS[type];
      const btn = document.createElement("button");
      btn.className = "bbtn";
      btn.dataset.type = type;
      const key = document.createElement("span");
      key.className = "bkey";
      key.textContent = String(i + 1);
      const cv = document.createElement("canvas");
      cv.width = 46;
      cv.height = 46;
      const nm = document.createElement("span");
      nm.className = "bname";
      nm.textContent = def.name;
      const cost = document.createElement("span");
      cost.className = "bcost";
      cost.textContent = `$${def.cost}`;
      btn.append(key, cv, nm, cost);
      btn.addEventListener("click", () => {
        if (!ui.s || ui.s.over || ui.paused) return;
        const ok = canBuild(ui.s, type);
        if (!ok.ok) { toast(ok.reason, "warn"); return; }
        ui.onBuild(type);
      });
      bar.insertBefore(btn, info);
    });
  }
  for (const btn of bar.querySelectorAll(".bbtn")) {
    const def = PLANTS[btn.dataset.type];
    btn.disabled = s.funds < def.cost || s.plants.length >= PLOTS;
    const ctx = btn.querySelector("canvas").getContext("2d");
    drawPlantIcon(ctx, { type: btn.dataset.type, id: 7, offlineUntil: 0, stored: 60, _tNow: s.t }, 23, 25, s.t, 0);
  }
  bar.querySelector("#buildinfo").textContent =
    s.plants.length >= PLOTS
      ? "no empty plots left — click a plant to sell it and free one up"
      : "click a plant to sell it · keys 1–6 build · space pauses";
}

// ---------- popup (click a built plant) ----------

export function openPopup(plotIndex) {
  const s = ui.s;
  if (!s) return;
  const p = s.plants[plotIndex];
  const pop = $("#popup");
  if (!p) { closePopup(); return; }
  const r = plotRect(plotIndex);
  const stage = $("#stage").getBoundingClientRect();
  const scale = stage.width / 1280;
  const left = Math.max(8, Math.min((r.x + r.w / 2) * scale - 100, stage.width - 210));
  const top = Math.max(8, (r.y - 165) * scale);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  pop.style.display = "block";
  const def = PLANTS[p.type];
  const offline = s.t < p.offlineUntil;
  const capLine = p.type === "battery"
    ? `${Math.round(p.stored ?? 0)} / ${def.energy} MWh stored · ${def.cap} MW`
    : `${def.cap} MW capacity`;
  const stat = offline
    ? `<div class="pstat off">⚠ offline — ${p.offlineReason} (day ${Math.ceil(p.offlineUntil / 24)})</div>`
    : `<div class="pstat">● online</div>`;
  pop.innerHTML = `<h3>${def.name}</h3>
    <div class="pstat">${capLine}</div>
    ${stat}
    <div class="pdesc">${def.desc}</div>
    <div class="pbtns">
      <button class="hud-btn" id="pop-sell">Sell · +$${Math.round(def.cost * SELL_REFUND)}</button>
      <button class="hud-btn" id="pop-close">Close</button>
    </div>`;
  pop.querySelector("#pop-sell").addEventListener("click", () => {
    ui.onSell(plotIndex);
    closePopup();
  });
  pop.querySelector("#pop-close").addEventListener("click", closePopup);
}

export function closePopup() {
  $("#popup").style.display = "none";
}

// ---------- overlays ----------

function showCard(title, body, buttons) {
  const ov = $("#overlay");
  ov.classList.add("show");
  ov.innerHTML = `<div class="card">
    <h1>${title}</h1>
    ${body}
    <div class="btnrow">${buttons
      .map((b) => `<button class="hud-btn${b.primary ? " primary" : ""}" data-act="${b.act}">${b.label}</button>`)
      .join("")}</div>
  </div>`;
  for (const b of buttons) {
    ov.querySelector(`[data-act="${b.act}"]`).addEventListener("click", () => {
      hideOverlay();
      if (b.fn) b.fn();
    });
  }
}

export function hideOverlay() {
  $("#overlay").classList.remove("show");
}

export function showPaused() {
  showCard(
    `<span class="boltbig">⏸</span>Paused`,
    `<p class="paused-big">catch your breath</p>
     <div class="howto">
       <span class="k">Space</span> pause / resume<br />
       <span class="k">1–6</span> build plants · click a plant to sell it<br />
       <span class="k">S</span> save to file · <span class="k">E</span> load from file<br />
       <span class="k">Esc</span> back to menu
     </div>`,
    [
      { act: "resume", label: "▶ Resume", primary: true, fn: () => ui.onPause(false) },
      { act: "export", label: "💾 Save to file", fn: () => ui.onExport() },
      { act: "import", label: "📂 Load from file", fn: () => ui.onImportFile() },
      { act: "quit", label: "☰ Menu", fn: () => confirmQuit() },
    ]
  );
}

function confirmQuit() {
  showCard(
    `<span class="boltbig">☰</span>Back to menu?`,
    `<p class="tag">Your town is auto-saved — pick it up from the menu any time.</p>`,
    [
      { act: "yes", label: "Quit", primary: true, fn: () => ui.onQuit() },
      { act: "no", label: "Stay", fn: () => {} },
    ]
  );
}

export function showGameOver(s, best) {
  ui.screen = "gameover";
  setMain(false);
  closePopup();
  const table = best.list
    .map(
      (e, i) =>
        `<tr class="${i === best.index ? "me" : ""}"><td>${i + 1}</td><td>${e.score}</td><td>Year ${e.year} · day ${e.days}</td><td>${e.date}</td></tr>`
    )
    .join("");
  showCard(
    `<span class="boltbig">🌑</span>The lights went out`,
    `<p class="tag">${s.over.cause === "broke" ? "The company ran out of money." : "The town's stability collapsed."}</p>
     <div class="scorebig">${s.over.score}</div>
     <div class="scorebreak">days survived: ${s.over.days} · energy delivered: ${fmtMWh(s.over.mwh)} · plants: ${s.over.plants}</div>
     <table class="best">
       <thead><tr><th>#</th><th>score</th><th>run</th><th>date</th></tr></thead>
       <tbody>${table}</tbody>
     </table>`,
    [
      { act: "again", label: "▶ Play again", primary: true, fn: () => ui.onNewGame() },
      { act: "menu", label: "☰ Main menu", fn: () => ui.onQuit() },
    ]
  );
}

// ---------- menu ----------

export function showMenu() {
  ui.screen = "menu";
  setMain(false);
  closePopup();
  hideOverlay();
  $("#menu").hidden = false;
  $("#btn-continue").disabled = !hasSave();
}

export function hideMenu() {
  $("#menu").hidden = true;
}

// ---------- keyboard ----------

export function initKeyboard() {
  window.addEventListener("keydown", (e) => {
    if (ui.screen !== "game") return;
    if (e.code === "Space") {
      e.preventDefault();
      ui.onPause(!ui.paused);
      return;
    }
    if (ui.paused || overlayShown()) return;
    if (e.key === "Escape") {
      closePopup();
      confirmQuit();
      return;
    }
    const i = "123456".indexOf(e.key);
    if (i >= 0) {
      const type = BUILD_ORDER[i];
      const ok = canBuild(ui.s, type);
      if (ok.ok) ui.onBuild(type);
      else toast(ok.reason, "warn");
    }
    if (e.key === "s" || e.key === "S") ui.onExport();
    if (e.key === "e" || e.key === "E") ui.onImportFile();
  });
}

// ---------- canvas input ----------

function plotAt(x, y) {
  for (let i = 0; i < PLOTS; i++) {
    const r = plotRect(i);
    if (x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 4 && y <= r.y + r.h + 14) return i;
  }
  return -1;
}

export function initCanvasInput(canvas) {
  const toWorld = (ev) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * 1280,
      y: ((ev.clientY - rect.top) / rect.height) * 560,
    };
  };
  canvas.addEventListener("mousemove", (ev) => {
    if (ui.screen !== "game" || !ui.s) return;
    const { x, y } = toWorld(ev);
    ui.hover = plotAt(x, y);
    canvas.style.cursor = ui.hover >= 0 && ui.s.plants[ui.hover] ? "pointer" : "default";
  });
  canvas.addEventListener("mouseleave", () => { ui.hover = -1; });
  canvas.addEventListener("click", (ev) => {
    if (ui.screen !== "game" || !ui.s || ui.paused) return;
    const { x, y } = toWorld(ev);
    const hit = plotAt(x, y);
    if (hit >= 0 && ui.s.plants[hit]) openPopup(hit);
    else closePopup();
  });
}

// ---------- menu buttons ----------

export function initMenuButtons() {
  $("#btn-new").addEventListener("click", () => {
    const doIt = () => ui.onNewGame();
    if (hasSave()) {
      showCard(
        `<span class="boltbig">⚡</span>Start a new game?`,
        `<p class="tag">You have a saved town. Starting over will replace it.</p>`,
        [
          { act: "yes", label: "Start new game", primary: true, fn: doIt },
          { act: "no", label: "Cancel", fn: () => {} },
        ]
      );
    } else doIt();
  });
  $("#btn-continue").addEventListener("click", () => ui.onContinue());
  $("#btn-import").addEventListener("click", () => ui.onImportFile());
}

export function init() {
  initKeyboard();
  initMenuButtons();
  ui.best = loadBest();
}
