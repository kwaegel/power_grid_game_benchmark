export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function lerpColor(c1, c2, t) {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t)),
  ];
}

export const css = (c, a = 1) =>
  a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`;

// Circular gaussian bump over a year (120 days).
export function circGauss(doy, center, width) {
  let d = Math.abs(doy - center);
  if (d > 60) d = 120 - d;
  return Math.exp(-(d * d) / (2 * width * width));
}

export function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function fmtMoney(v) {
  return "$" + Math.round(v).toLocaleString("en-US");
}

export function fmtMWh(v) {
  if (v >= 1e6) return (v / 1e6).toFixed(1) + "M MWh";
  if (v >= 1e3) return (v / 1e3).toFixed(1) + "k MWh";
  return Math.round(v) + " MWh";
}

// Deterministic pseudo-random sequence (for stable decorative positions).
export function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
