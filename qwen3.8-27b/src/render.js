import { PLANTS, PLOTS } from "./constants.js";
import { clamp, lerp, lerpColor, css, roundRect, seededRng } from "./util.js";

// ---------- palettes ----------

const SKY = {
  spring: [[186, 226, 240], [233, 247, 236], [54, 64, 98], [74, 86, 124]],
  summer: [[144, 206, 238], [255, 243, 214], [42, 54, 92], [60, 72, 114]],
  autumn: [[242, 216, 184], [249, 233, 209], [62, 54, 88], [80, 68, 106]],
  winter: [[214, 228, 240], [240, 246, 250], [44, 58, 90], [60, 74, 110]],
};
const GROUND = {
  spring: [191, 224, 176], summer: [169, 216, 154], autumn: [216, 201, 160], winter: [232, 238, 242],
};
const GROUND_NIGHT = [52, 62, 86];
const HILL = {
  spring: [172, 210, 168], summer: [151, 200, 140], autumn: [196, 178, 132], winter: [210, 220, 228],
};
const HILL_NIGHT = [48, 58, 82];

const HOUSE_COLORS = ["#f5c9c0", "#c9e7d8", "#fbe3c0", "#d9cef0", "#f7e8b0"];
const ROOF_COLORS = ["#e0a49a", "#a4cfb4", "#eebd8e", "#bfa9dc", "#e6d189"];

// ---------- layout ----------

const W = 1280, H = 560;
const GRASS_Y = 400;
export const PLOT_W = 84, PLOT_H = 78, PLOT_GAP = 13, PLOT_Y = 432;
export const PLOT_X0 = W - (PLOTS * PLOT_W + (PLOTS - 1) * PLOT_GAP) - 22;

export function plotRect(i) {
  return { x: PLOT_X0 + i * (PLOT_W + PLOT_GAP), y: PLOT_Y, w: PLOT_W, h: PLOT_H };
}
export function plotAt(x, y) {
  for (let i = 0; i < PLOTS; i++) {
    const r = plotRect(i);
    if (x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 4 && y <= r.y + r.h + 14) return i;
  }
  return -1;
}

// ---------- decorative constants ----------

const rng = seededRng(42);
const STARS = Array.from({ length: 60 }, () => ({ x: rng() * W, y: rng() * 300, r: 0.8 + rng() * 1.4, p: rng() * 6 }));
const CLOUDS = Array.from({ length: 4 }, (_, i) => ({
  x0: rng() * W, y: 40 + rng() * 110, s: 0.7 + rng() * 0.8, v: 4 + rng() * 6,
}));
const HOUSE_XS = [36, 112, 188, 264, 340];

// ---------- helpers ----------

function seasonName(d) {
  const m = Math.floor((d % 120) / 10);
  if (m === 11 || m <= 1) return "winter";
  if (m <= 4) return "spring";
  if (m <= 7) return "summer";
  return "autumn";
}

export function nightness(h) {
  if (h >= 7 && h < 17) return 0;
  if (h >= 17 && h < 20) return (h - 17) / 3;
  if (h >= 20 || h < 4) return 1;
  return 1 - (h - 4) / 3;
}

function face(ctx, x, y, asleep, sad) {
  ctx.strokeStyle = "rgba(74,64,56,0.8)";
  ctx.fillStyle = "rgba(74,64,56,0.8)";
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  if (asleep) {
    ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x - 2, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 2, y); ctx.lineTo(x + 7, y); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(x - 4.5, y, 1.9, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 4.5, y, 1.9, 0, 7); ctx.fill();
  }
  ctx.beginPath();
  if (sad) ctx.arc(x, y + 7.5, 3.4, Math.PI * 1.15, Math.PI * 1.85);
  else ctx.arc(x, y + 3.5, 3.4, Math.PI * 0.15, Math.PI * 0.85);
  ctx.stroke();
}

// ---------- plant icons (shared by world + build bar) ----------

export function drawPlantIcon(ctx, p, cx, cy, t, n) {
  const type = p.type;
  const offline = p.offlineUntil > 0 && (p._tNow ?? t) < p.offlineUntil;
  ctx.save();
  if (offline) ctx.globalAlpha = 0.55;

  if (type === "coal") {
    // smoke
    const soot = 0.5 + 0.5 * Math.sin(t * 2.2);
    ctx.fillStyle = `rgba(210,205,200,${0.35 + soot * 0.25})`;
    ctx.beginPath(); ctx.arc(cx + 14, cy + 6 - soot * 6, 5 + soot * 2, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(210,205,200,${0.25 + soot * 0.2})`;
    ctx.beginPath(); ctx.arc(cx + 19, cy - 2 - soot * 5, 4 + soot * 2, 0, 7); ctx.fill();
    // chimney
    ctx.fillStyle = "#b98b96";
    roundRect(ctx, cx + 8, cy + 12, 12, 26, 4); ctx.fill();
    // body
    ctx.fillStyle = "#d8a7b1";
    ctx.strokeStyle = "#b98b96";
    ctx.lineWidth = 2;
    roundRect(ctx, cx - 28, cy + 26, 56, 36, 13); ctx.fill(); ctx.stroke();
    face(ctx, cx - 8, cy + 40, n > 0.7, false);
  } else if (type === "gas") {
    // flame
    const fl = 0.75 + 0.25 * Math.sin(t * 9 + Math.sin(t * 13));
    ctx.fillStyle = "#ffb457";
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + 16);
    ctx.quadraticCurveTo(cx - 6, cy + 2, cx, cy - 4 - 5 * fl);
    ctx.quadraticCurveTo(cx + 6, cy + 2, cx + 5, cy + 16);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#ffe08a";
    ctx.beginPath();
    ctx.moveTo(cx - 2.6, cy + 15);
    ctx.quadraticCurveTo(cx - 3, cy + 8, cx, cy + 4 - 2 * fl);
    ctx.quadraticCurveTo(cx + 3, cy + 8, cx + 2.6, cy + 15);
    ctx.closePath(); ctx.fill();
    // tank
    ctx.fillStyle = "#8fd3c8";
    ctx.strokeStyle = "#5fb3a6";
    ctx.lineWidth = 2;
    roundRect(ctx, cx - 20, cy + 16, 40, 46, 17); ctx.fill(); ctx.stroke();
    face(ctx, cx, cy + 34, n > 0.7, false);
  } else if (type === "solar") {
    // legs
    ctx.fillStyle = "#c9a15a";
    roundRect(ctx, cx - 18, cy + 46, 7, 16, 3); ctx.fill();
    roundRect(ctx, cx + 11, cy + 46, 7, 16, 3); ctx.fill();
    // panel
    ctx.save();
    ctx.translate(cx, cy + 34);
    ctx.rotate(-0.16);
    ctx.fillStyle = "#ffd97a";
    ctx.strokeStyle = "#e0a93e";
    ctx.lineWidth = 2;
    roundRect(ctx, -30, -17, 60, 34, 9); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "rgba(224,169,62,0.8)";
    ctx.lineWidth = 1.5;
    for (const gx of [-10, 10]) { ctx.beginPath(); ctx.moveTo(gx, -17); ctx.lineTo(gx, 17); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-30, 0); ctx.lineTo(30, 0); ctx.stroke();
    ctx.restore();
    face(ctx, cx, cy + 24, n > 0.7, false);
  } else if (type === "wind") {
    // base face box
    ctx.fillStyle = "#cfe8d8";
    ctx.strokeStyle = "#9cc7ae";
    ctx.lineWidth = 2;
    roundRect(ctx, cx - 15, cy + 50, 30, 15, 7); ctx.fill(); ctx.stroke();
    face(ctx, cx, cy + 55, n > 0.7, false);
    // pole
    ctx.fillStyle = "#cfd8e3";
    roundRect(ctx, cx - 3, cy + 12, 6, 42, 3); ctx.fill();
    // blades
    const spin = t * (0.5 + windRotFactor(p) * 2.2) + (p.id || 0);
    ctx.fillStyle = "#f4f7fa";
    ctx.strokeStyle = "#b9c4d2";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const a = spin + (i * Math.PI * 2) / 3;
      ctx.save();
      ctx.translate(cx, cy + 14);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(0, -11, 3.6, 11, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = "#e8edf3";
    ctx.strokeStyle = "#b9c4d2";
    ctx.beginPath(); ctx.arc(cx, cy + 14, 4.5, 0, 7); ctx.fill(); ctx.stroke();
  } else if (type === "nuclear") {
    // dome
    ctx.fillStyle = "#c9b8e8";
    ctx.strokeStyle = "#a48fd0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy + 58, 29, Math.PI, 0);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // core glow
    const pulse = 0.6 + 0.4 * Math.sin(t * 4);
    ctx.save();
    ctx.shadowColor = "rgba(255,214,110,0.9)";
    ctx.shadowBlur = 10 * pulse;
    ctx.fillStyle = "#ffdf85";
    ctx.beginPath(); ctx.arc(cx, cy + 40, 5.5, 0, 7); ctx.fill();
    ctx.restore();
    // door
    ctx.fillStyle = "#a48fd0";
    roundRect(ctx, cx - 6, cy + 48, 12, 10, 4); ctx.fill();
    face(ctx, cx, cy + 32, n > 0.7, false);
  } else if (type === "battery") {
    const stored = clamp(p.stored ?? 0, 0, PLANTS.battery.energy);
    // terminal
    ctx.fillStyle = "#7fc8a9";
    roundRect(ctx, cx - 8, cy + 10, 16, 8, 3); ctx.fill();
    // body
    ctx.fillStyle = "#a8e6c3";
    ctx.strokeStyle = "#6cbf95";
    ctx.lineWidth = 2;
    roundRect(ctx, cx - 19, cy + 16, 38, 50, 13); ctx.fill(); ctx.stroke();
    // fill
    const fh = 40 * (stored / PLANTS.battery.energy);
    ctx.save();
    roundRect(ctx, cx - 14, cy + 21, 28, 40, 9); ctx.clip();
    ctx.fillStyle = "#ffd97a";
    ctx.fillRect(cx - 14, cy + 61 - fh, 28, fh);
    ctx.restore();
    // bolt glyph
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.moveTo(cx + 2, cy + 24); ctx.lineTo(cx - 5, cy + 38); ctx.lineTo(cx - 1, cy + 38);
    ctx.lineTo(cx - 2, cy + 46); ctx.lineTo(cx + 5, cy + 32); ctx.lineTo(cx + 1, cy + 32);
    ctx.closePath(); ctx.fill();
    face(ctx, cx, cy + 34, n > 0.7, false);
  }
  ctx.restore();
}

// wind icon rotation follows the global wind factor; pass a fake t for icons
function windRotFactor(p) {
  const t = (p._tNow ?? 0);
  return clamp(0.55 + 0.45 * Math.sin(t * 0.11) * Math.sin(t * 0.043 + 1.7), 0.1, 1);
}

// ---------- world ----------

export function drawWorld(ctx, s, fx = {}) {
  const day = Math.floor(s.t / 24);
  const h = s.t % 24;
  const doy = day % 120;
  const season = seasonName(doy);
  const n = nightness(h);
  const weather = s.weather[day] || "sunny";
  ctx.save();

  // sky
  const sk = SKY[season];
  const top = lerpColor(sk[0], sk[2], n);
  const bot = lerpColor(sk[1], sk[3], n);
  const grad = ctx.createLinearGradient(0, 0, 0, GRASS_Y);
  grad.addColorStop(0, css(top));
  grad.addColorStop(1, css(bot));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, GRASS_Y);

  // stars
  if (n > 0.35) {
    const a = (n - 0.35) / 0.65;
    for (const st of STARS) {
      const tw = 0.5 + 0.5 * Math.sin(s.t * 0.8 + st.p);
      ctx.fillStyle = `rgba(255,255,240,${a * tw * 0.9})`;
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 7); ctx.fill();
    }
  }

  // sun / moon
  const hh = h < 12 ? h + 24 : h;
  if (h >= 5.5 && h <= 19.5) {
    const t = (h - 5.5) / 14;
    const x = 90 + t * 1100, y = 205 - Math.sin(Math.PI * t) * 150;
    ctx.save();
    ctx.shadowColor = "rgba(255,217,122,0.9)";
    ctx.shadowBlur = 30;
    ctx.fillStyle = "#ffd97a";
    ctx.beginPath(); ctx.arc(x, y, 24, 0, 7); ctx.fill();
    ctx.restore();
  } else if (hh >= 18.5 && hh <= 31) {
    const t = (hh - 18.5) / 12.5;
    const x = 90 + t * 1100, y = 195 - Math.sin(Math.PI * t) * 140;
    ctx.fillStyle = "#f0ede0";
    ctx.beginPath(); ctx.arc(x, y, 18, 0, 7); ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,0.08)";
    ctx.beginPath(); ctx.arc(x - 5, y - 3, 4, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 6, y + 5, 3, 0, 7); ctx.fill();
  }

  // clouds
  for (const c of CLOUDS) {
    const x = ((c.x0 + s.t * c.v * 6) % (W + 240)) - 120;
    drawCloud(ctx, x, c.y, c.s, weather, n);
  }
  if (weather === "cloudy" || weather === "storm" || weather === "rain") {
    drawCloud(ctx, ((s.t * 30) % (W + 240)) - 120, 90, 1.15, weather, n);
    drawCloud(ctx, ((s.t * 30 + 500) % (W + 240)) - 120, 150, 0.9, weather, n);
  }

  // hills
  const hillC = lerpColor(HILL[season], HILL_NIGHT, n);
  ctx.fillStyle = css(hillC);
  ctx.beginPath();
  ctx.moveTo(0, GRASS_Y);
  ctx.quadraticCurveTo(180, GRASS_Y - 70, 420, GRASS_Y - 18);
  ctx.quadraticCurveTo(640, GRASS_Y - 60, 880, GRASS_Y - 12);
  ctx.quadraticCurveTo(1080, GRASS_Y - 55, 1280, GRASS_Y - 20);
  ctx.lineTo(1280, GRASS_Y);
  ctx.closePath();
  ctx.fill();

  // grass
  const gnd = lerpColor(GROUND[season], GROUND_NIGHT, n);
  ctx.fillStyle = css(gnd);
  ctx.fillRect(0, GRASS_Y, W, H - GRASS_Y);

  // houses
  const coverage = fx.coverage ?? 1;
  const litCount = Math.round(10 * clamp(coverage, 0, 1));
  let winIdx = 0;
  for (let i = 0; i < HOUSE_XS.length; i++) {
    drawHouse(ctx, HOUSE_XS[i], i, litCount, winIdx, n);
    winIdx += 2;
  }

  // plots + plants
  const last = s.last || { plantUse: {}, demand: 0, delivered: 0 };
  for (let i = 0; i < PLOTS; i++) {
    const r = plotRect(i);
    const cx = r.x + r.w / 2, cy = r.y;
    const p = s.plants[i];
    // plot plate
    ctx.fillStyle = n > 0.5 ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.35)";
    roundRect(ctx, r.x, r.y, r.w, r.h, 18);
    ctx.fill();
    if (fx.hover === i) {
      ctx.strokeStyle = "rgba(127,200,169,0.9)";
      ctx.lineWidth = 3;
      roundRect(ctx, r.x - 2, r.y - 2, r.w + 4, r.h + 4, 20);
      ctx.stroke();
    }
    if (p) {
      p._tNow = s.t;
      drawPlantIcon(ctx, p, cx, cy, s.t, n);
      const offline = s.t < p.offlineUntil;
      if (offline) {
        ctx.fillStyle = "rgba(90,90,110,0.25)";
        roundRect(ctx, r.x, r.y, r.w, r.h, 18); ctx.fill();
        tag(ctx, cx, r.y + r.h + 14, offlineTag(p.offlineReason), "#c4573e");
      } else {
        const use = Math.round(last.plantUse[p.id] || 0);
        const cap = PLANTS[p.type].cap;
        const extra = p.type === "battery" ? `· ${Math.round(p.stored ?? 0)} MWh` : `· ${use}/${cap} MW`;
        tag(ctx, cx, r.y + r.h + 14, extra, n > 0.5 ? "rgba(255,255,255,0.85)" : "#6b5d4f");
      }
    } else {
      ctx.strokeStyle = "rgba(120,100,80,0.25)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      roundRect(ctx, r.x, r.y, r.w, r.h, 18);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(120,100,80,0.3)";
      ctx.font = "700 26px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("+", cx, cy + r.h / 2 + 9);
    }
  }

  // weather overlays (winter shows snow instead of rain)
  const isSnow = weather === "cold" || (season === "winter" && (weather === "rain" || weather === "storm"));
  if ((weather === "rain" || weather === "storm") && !isSnow) drawRain(ctx, s, weather === "storm");
  if (isSnow) drawSnow(ctx, s, weather === "storm");
  if (weather === "hot") {
    ctx.fillStyle = "rgba(255,150,60,0.10)";
    ctx.fillRect(0, 0, W, H);
  }
  if (weather === "storm") {
    ctx.fillStyle = "rgba(70,80,100,0.22)";
    ctx.fillRect(0, 0, W, H);
    flash = Math.random() < 0.006 ? 1 : flash * 0.86;
  } else flash *= 0.86;
  if (flash > 0.04) {
    ctx.fillStyle = `rgba(255,255,255,${flash * 0.45})`;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.restore();
}

let flash = 0;

function drawCloud(ctx, x, y, s, weather, n) {
  const grey = weather === "storm" || weather === "rain" || weather === "cloudy";
  const base = grey ? (n > 0.5 ? [120, 128, 148] : [178, 186, 200]) : n > 0.5 ? [150, 156, 176] : [255, 255, 255];
  ctx.fillStyle = css(base, grey ? 0.95 : 0.85);
  ctx.beginPath();
  ctx.arc(x, y, 16 * s, 0, 7);
  ctx.arc(x + 18 * s, y - 8 * s, 14 * s, 0, 7);
  ctx.arc(x + 38 * s, y, 15 * s, 0, 7);
  ctx.arc(x + 18 * s, y + 6 * s, 15 * s, 0, 7);
  ctx.fill();
}

function drawHouse(ctx, x, i, litCount, winStart, n) {
  const y0 = GRASS_Y; // body bottom
  const bodyTop = y0 - 46;
  // roof
  ctx.fillStyle = ROOF_COLORS[i];
  roundRect(ctx, x - 5, bodyTop - 18, 70, 26, 12);
  ctx.fill();
  // body
  ctx.fillStyle = HOUSE_COLORS[i];
  ctx.strokeStyle = "rgba(90,70,50,0.15)";
  ctx.lineWidth = 1.5;
  roundRect(ctx, x, bodyTop, 60, 46, 8);
  ctx.fill(); ctx.stroke();
  // door
  ctx.fillStyle = "rgba(90,70,50,0.35)";
  roundRect(ctx, x + 24, y0 - 24, 13, 24, 5);
  ctx.fill();
  // windows
  const wx = [x + 9, x + 39];
  for (let k = 0; k < 2; k++) {
    const idx = winStart + k;
    const lit = idx < litCount && n > 0.25;
    ctx.fillStyle = lit ? "#ffd97a" : n > 0.25 ? "rgba(40,50,70,0.35)" : "rgba(255,255,255,0.75)";
    if (lit) {
      ctx.save();
      ctx.shadowColor = "rgba(255,217,122,0.8)";
      ctx.shadowBlur = 8;
      roundRect(ctx, wx[k], bodyTop + 8, 11, 11, 3);
      ctx.fill();
      ctx.restore();
    } else {
      roundRect(ctx, wx[k], bodyTop + 8, 11, 11, 3);
      ctx.fill();
    }
  }
}

function tag(ctx, x, y, text, color) {
  ctx.font = "700 11.5px system-ui";
  ctx.textAlign = "center";
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function offlineTag(reason) {
  return {
    storm: "🌩️ down", break: "🔧 repairing", refuel: "☢️ refuelling",
  }[reason] || "offline";
}

function drawRain(ctx, s, storm) {
  ctx.strokeStyle = `rgba(160,190,230,${storm ? 0.5 : 0.35})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 70; i++) {
    const x = (i * 71 + s.t * 260) % (W + 40) - 20;
    const y = (i * 137 + s.t * 520) % (H + 40) - 20;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 5, y + 12);
  }
  ctx.stroke();
}

function drawSnow(ctx, s, storm) {
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  const n = storm ? 90 : 45;
  for (let i = 0; i < n; i++) {
    const x = (i * 97 + s.t * (storm ? 70 : 26) + Math.sin(i) * 20) % W;
    const y = (i * 61 + s.t * (storm ? 110 : 55)) % (GRASS_Y + 40);
    ctx.beginPath(); ctx.arc(x, y, storm ? 2.4 : 2, 0, 7); ctx.fill();
  }
}

// small icon for the forecast strip
export function drawWeatherIcon(ctx, kind, size, t) {
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  if (kind === "sunny" || kind === "hot") {
    ctx.shadowColor = "rgba(255,217,122,0.8)";
    ctx.shadowBlur = kind === "hot" ? 8 : 4;
    ctx.fillStyle = kind === "hot" ? "#ff9d4d" : "#ffd97a";
    ctx.beginPath(); ctx.arc(c, c, kind === "hot" ? c * 0.52 : c * 0.42, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = kind === "hot" ? "#ff9d4d" : "#ffd97a";
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + t * 0.1;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * c * 0.62, c + Math.sin(a) * c * 0.62);
      ctx.lineTo(c + Math.cos(a) * c * 0.78, c + Math.sin(a) * c * 0.78);
      ctx.stroke();
    }
  } else if (kind === "cloudy") {
    cloudish(ctx, c, c, 1, "#c6ccd8");
  } else if (kind === "rain") {
    cloudish(ctx, c, c - 2, 0.85, "#aab3c4");
    ctx.strokeStyle = "#7fb2e8";
    ctx.lineWidth = 2;
    for (const dx of [-6, 0, 6]) {
      ctx.beginPath();
      ctx.moveTo(c + dx, c + 6);
      ctx.lineTo(c + dx - 2, c + 12);
      ctx.stroke();
    }
  } else if (kind === "storm") {
    cloudish(ctx, c, c - 3, 0.85, "#8b93a8");
    ctx.fillStyle = "#ffd97a";
    ctx.beginPath();
    ctx.moveTo(c + 2, c + 3); ctx.lineTo(c - 3, c + 11); ctx.lineTo(c, c + 11);
    ctx.lineTo(c - 1, c + 17); ctx.lineTo(c + 4, c + 9); ctx.lineTo(c + 1, c + 9);
    ctx.closePath(); ctx.fill();
  } else if (kind === "hot") {
    // (handled above)
  } else if (kind === "cold") {
    ctx.strokeStyle = "#7fb2e8";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(c - Math.cos(a) * c * 0.5, c - Math.sin(a) * c * 0.5);
      ctx.lineTo(c + Math.cos(a) * c * 0.5, c + Math.sin(a) * c * 0.5);
      ctx.stroke();
    }
    ctx.fillStyle = "#7fb2e8";
    ctx.beginPath(); ctx.arc(c, c, 3, 0, 7); ctx.fill();
  }
  ctx.restore();
}

function cloudish(ctx, c, cy, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(c - 5 * s, cy, 7 * s, 0, 7);
  ctx.arc(c + 2 * s, cy - 3 * s, 6 * s, 0, 7);
  ctx.arc(c + 8 * s, cy, 6.5 * s, 0, 7);
  ctx.fill();
}
