// Stacked supply-by-source chart with the demand line, for the last 72 hours.
import { SOURCE_ORDER, SOURCE_COLORS, SUN } from './config.js';
import { timeOf } from './sim.js';

const SLOTS = 72;

export function drawChart(canvas, s) {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = r.width, H = r.height;
  ctx.clearRect(0, 0, W, H);
  const L = 40, R = 6, T = 8, B = 18;
  const w = W - L - R, h = H - T - B;
  const hist = s.history.slice(-SLOTS);
  if (!hist.length) return;
  let max = 10;
  for (const e of hist) { max = Math.max(max, e.d * 1.08); let tot = 0; for (const k of SOURCE_ORDER) tot += e.src[k] || 0; max = Math.max(max, tot); }
  const step = niceStep(max / 4);
  max = Math.ceil(max / step) * step;
  const X = (i) => L + (i + SLOTS - hist.length) / (SLOTS - 1) * w;
  const Y = (v) => T + h - (v / max) * h;

  // night bands + day separators
  ctx.font = '700 10px ui-rounded, Nunito, system-ui, sans-serif';
  for (let i = 0; i < hist.length; i++) {
    const t = timeOf(hist[i].h);
    const [rise, set] = SUN[t.season];
    if (t.hod < rise || t.hod >= set) { ctx.fillStyle = 'rgba(199,166,232,0.13)'; ctx.fillRect(X(i) - w / (SLOTS - 1) / 2, T, w / (SLOTS - 1) + 0.5, h); }
    if (t.hod === 0) {
      ctx.strokeStyle = 'rgba(155,140,163,0.35)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(X(i), T); ctx.lineTo(X(i), T + h); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#9b8ca3'; ctx.textAlign = 'left'; ctx.fillText(`Day ${t.dos + 1}`, Math.min(X(i) + 3, W - 34), H - 5);
    }
  }
  // grid
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let v = 0; v <= max + 0.01; v += step) {
    ctx.strokeStyle = 'rgba(155,140,163,0.18)'; ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(L + w, Y(v)); ctx.stroke();
    ctx.fillStyle = '#9b8ca3'; ctx.fillText(`${Math.round(v)}`, L - 6, Y(v));
  }
  ctx.save(); ctx.translate(10, T + h / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('MW', 0, 0); ctx.restore();

  // stacked areas
  const base = new Array(hist.length).fill(0);
  for (const k of SOURCE_ORDER) {
    const top = hist.map((e, i) => base[i] + (e.src[k] || 0));
    if (top.every((v, i) => v - base[i] < 0.01)) continue;
    ctx.beginPath();
    hist.forEach((e, i) => (i ? ctx.lineTo(X(i), Y(top[i])) : ctx.moveTo(X(i), Y(top[i]))));
    for (let i = hist.length - 1; i >= 0; i--) ctx.lineTo(X(i), Y(base[i]));
    ctx.closePath(); ctx.fillStyle = SOURCE_COLORS[k]; ctx.fill();
    for (let i = 0; i < hist.length; i++) base[i] = top[i];
  }
  // shortfall (hatched red between supply and demand)
  ctx.save();
  const pat = hatch(ctx);
  for (let i = 0; i < hist.length; i++) {
    const e = hist[i];
    if (e.short < 0.05) continue;
    const x0 = X(i) - w / (SLOTS - 1) / 2, ww = w / (SLOTS - 1) + 0.5;
    ctx.fillStyle = pat; ctx.fillRect(x0, Y(e.d), ww, Y(e.d - e.short) - Y(e.d));
  }
  ctx.restore();
  // demand line
  ctx.beginPath();
  hist.forEach((e, i) => (i ? ctx.lineTo(X(i), Y(e.d)) : ctx.moveTo(X(i), Y(e.d))));
  ctx.strokeStyle = '#574860'; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.stroke();
  // "now" dot
  const li = hist.length - 1;
  ctx.beginPath(); ctx.arc(X(li), Y(hist[li].d), 4, 0, Math.PI * 2); ctx.fillStyle = '#f59ac0'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
}

let patCache = null;
function hatch(ctx) {
  if (patCache) return ctx.createPattern(patCache, 'repeat');
  const c = document.createElement('canvas'); c.width = 8; c.height = 8;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(248,194,194,0.9)'; g.fillRect(0, 0, 8, 8);
  g.strokeStyle = '#ec7c7c'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-2, 10); g.lineTo(10, -2); g.stroke();
  patCache = c;
  return ctx.createPattern(c, 'repeat');
}
function niceStep(x) {
  const p = 10 ** Math.floor(Math.log10(x));
  const n = x / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
