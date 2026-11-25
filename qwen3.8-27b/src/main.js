import { HOURS_PER_REAL_SEC, PLANTS } from "./constants.js";
import { newGame, tick, canBuild, build, sell, scoreOf, setToast, dayOf, demandMW } from "./game.js";
import { drawWorld } from "./render.js";
import * as save from "./save.js";
import * as uiMod from "./ui.js";
import { ui } from "./ui.js";

const $ = (sel) => document.querySelector(sel);
const canvas = $("#world");
const ctx = canvas.getContext("2d");

setToast(uiMod.toast);

// ---------- screens ----------

function startNew() {
  const s = newGame();
  save.saveGame(s);
  enterGame(s);
}

function continueGame() {
  const s = save.loadSave();
  if (!s) { uiMod.toast("No saved game found", "warn"); return; }
  enterGame(s);
}

function enterGame(s) {
  ui.s = s;
  ui.paused = false;
  ui.screen = "game";
  uiMod.hideMenu();
  uiMod.hideOverlay();
  for (const sel of ["#hud", "#forecast", "#buildbar"]) $(sel).hidden = false;
  uiMod.closePopup();
  uiMod.toast(`Welcome to Year ${Math.floor(s.t / 24 / 120) + 1}!`, "info");
}

function toMenu() {
  if (ui.s && !ui.s.over) save.saveGame(ui.s);
  ui.s = null;
  ui.paused = false;
  uiMod.showMenu();
}

function gameOver(s) {
  const best = save.recordBest(s.over);
  save.clearSave();
  uiMod.showGameOver(s, best);
}

// ---------- loop ----------

let lastFrame = performance.now();
let lastHUD = 0;

function frame(now) {
  const dt = Math.min(0.25, (now - lastFrame) / 1000);
  lastFrame = now;

  if (ui.screen === "game" && ui.s && !ui.paused) {
    const s = ui.s;
    tick(s, dt * HOURS_PER_REAL_SEC);
    if (s.over) {
      gameOver(s);
    } else {
      // periodic autosave (1 real second)
      if (now - lastSave > 1000) {
        save.saveGame(s);
        lastSave = now;
      }
    }
  }

  // draw
  ctx.clearRect(0, 0, 1280, 560);
  if (ui.screen === "game" && ui.s) {
    const s = ui.s;
    const last = s.last;
    const coverage = last && last.demand > 0 ? last.delivered / last.demand : 1;
    drawWorld(ctx, s, { coverage, hover: ui.hover, selected: ui.selected });
  } else if (ui.screen === "menu") {
    drawMenuBackdrop();
  }

  // HUD at ~10fps is plenty
  if (ui.screen === "game" && ui.s && now - lastHUD > 120) {
    lastHUD = now;
    uiMod.updateHUD();
    uiMod.updateForecast();
    uiMod.updateBars();
  }

  requestAnimationFrame(frame);
}

let lastSave = 0;

function drawMenuBackdrop() {
  // soft sky so the menu isn't a dead wall
  const g = ctx.createLinearGradient(0, 0, 0, 560);
  g.addColorStop(0, `rgba(186,226,240,1)`);
  g.addColorStop(1, `rgba(233,247,236,1)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1280, 560);
  // sun
  ctx.save();
  ctx.shadowColor = "rgba(255,217,122,0.9)";
  ctx.shadowBlur = 40;
  ctx.fillStyle = "#ffd97a";
  ctx.beginPath();
  ctx.arc(1080, 140, 42, 0, 7);
  ctx.fill();
  ctx.restore();
  // ground
  ctx.fillStyle = "#bfd6b0";
  ctx.fillRect(0, 430, 1280, 130);
  ctx.fillStyle = "#acd2a6";
  ctx.beginPath();
  ctx.moveTo(0, 430);
  ctx.quadraticCurveTo(300, 385, 640, 425);
  ctx.quadraticCurveTo(980, 380, 1280, 420);
  ctx.lineTo(1280, 430);
  ctx.closePath();
  ctx.fill();
}

// ---------- wire ui callbacks ----------

ui.onNewGame = () => startNew();
ui.onContinue = () => continueGame();
ui.onQuit = () => toMenu(true);
ui.onPause = (p) => {
  if (ui.screen !== "game" || !ui.s) return;
  ui.paused = p;
  if (p) uiMod.showPaused();
  else {
    uiMod.hideOverlay();
    if (ui.s) save.saveGame(ui.s);
  }
};
ui.onBuild = (type) => {
  const s = ui.s;
  if (!s || s.over || ui.paused) return;
  const ok = canBuild(s, type);
  if (!ok.ok) { uiMod.toast(ok.reason, "warn"); return; }
  build(s, type);
  uiMod.toast(`Built ${PLANTS[type].name}!`, "info");
  save.saveGame(s);
  uiMod.updateBars();
};
ui.onSell = (plotIndex) => {
  const s = ui.s;
  if (!s || s.over) return;
  const r = sell(s, plotIndex);
  uiMod.toast(r, "info");
  save.saveGame(s);
};
ui.onExport = () => {
  if (!ui.s) return;
  save.exportSave(ui.s);
  uiMod.toast("Save file downloaded", "info");
};
ui.onImportFile = () => {
  const input = $("#fileimport");
  input.value = "";
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const s = await save.importSave(file);
      enterGame(s);
      uiMod.toast("Save loaded!", "good");
    } catch (e) {
      uiMod.toast(`Could not load save: ${e.message}`, "bad");
    }
  };
  input.click();
};

// ---------- boot ----------

uiMod.init();
uiMod.initCanvasInput(canvas);
toMenu();
requestAnimationFrame(frame);

// ---------- debug hook (play-testing only, harmless in prod) ----------

window._glowtown = {
  get s() { return ui.s; },
  set s(v) { ui.s = v; },
  tickHours(h) {
    if (ui.s && !ui.s.over) tick(ui.s, h);
  },
  newGame,
  scoreOf,
  dayOf,
  demandMW,
  save: () => save.saveGame(ui.s),
  load: save.loadSave,
};
