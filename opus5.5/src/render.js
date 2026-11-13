// Draws the valley map on a canvas: terrain, towns, plants, weather and disaster overlays.
import { GRID_W, GRID_H, SUN, EVENTS, PLANTS } from './config.js';
import { timeOf, capOf, energyOf, inRegion } from './sim.js';
import { rrect, drawPlant, drawTown, cloud, flame, drawEventIcon } from './icons.js';

const LAND = {
  grass: ['#c4e8a8', '#d2e99b', '#dfe2a4', '#e9f0ef'],
  hill: ['#b2dc9b', '#c3dc8e', '#d3d596', '#dde7e8'],
  forest: ['#bfe3a3', '#cbe398', '#dcdd9e', '#e6eeee'],
};
const TREE = ['#7fcf8a', '#76c47e', '#f0a066', '#9cc9a6'];
const TREE2 = ['#9fe0a3', '#8fd48c', '#f6c06b', '#cfe6d6'];
const hash = (x, y, k = 0) => { let h = (x * 374761393 + y * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export class MapRenderer {
  constructor(canvas) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.angles = {}; this.lastT = 0; this.shakeUntil = 0;
    this.flakes = Array.from({ length: 60 }, (_, i) => ({ x: hash(i, 1), y: hash(i, 2), s: 0.5 + hash(i, 3) }));
    this.resize();
  }
  resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width; this.h = r.height;
    this.c.width = Math.round(r.width * dpr); this.c.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ts = Math.floor(Math.min((this.w - 16) / GRID_W, (this.h - 16) / GRID_H));
    this.ox = Math.round((this.w - this.ts * GRID_W) / 2);
    this.oy = Math.round((this.h - this.ts * GRID_H) / 2);
  }
  tileAtPoint(px, py) {
    const x = Math.floor((px - this.ox) / this.ts), y = Math.floor((py - this.oy) / this.ts);
    return x >= 0 && y >= 0 && x < GRID_W && y < GRID_H ? { x, y } : null;
  }
  tileCenter(x, y) { return { x: this.ox + (x + 0.5) * this.ts, y: this.oy + (y + 0.5) * this.ts, s: this.ts }; }

  draw(s, now, ui = {}) {
    const ctx = this.ctx, ts = this.ts;
    const dt = Math.min(100, now - (this.lastT || now)); this.lastT = now;
    const t = timeOf(s.hour);
    const se = t.season;
    ctx.save();
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.fillStyle = '#f1e4d4'; ctx.fillRect(0, 0, this.w, this.h);
    if (now < this.shakeUntil) ctx.translate(Math.sin(now / 25) * 4, Math.cos(now / 31) * 3);

    // water (full bleed so neighbouring water tiles merge)
    const drought = s.events.active.some((e) => e.type === 'drought');
    const flood = s.events.active.some((e) => e.type === 'flood');
    for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
      const tile = s.map[y * GRID_W + x];
      if (tile.t !== 'sea' && tile.t !== 'river') continue;
      const px = this.ox + x * ts, py = this.oy + y * ts;
      ctx.fillStyle = tile.t === 'sea' ? '#93c9ea' : drought ? '#b9d6dc' : flood ? '#7dbde6' : '#a5d6f2';
      ctx.fillRect(px - 0.5, py - 0.5, ts + 1, ts + 1);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = Math.max(1.5, ts * 0.04); ctx.lineCap = 'round';
      const ph = (now / (tile.t === 'sea' ? 1800 : 900) + hash(x, y)) % 1;
      ctx.beginPath();
      for (let k = 0; k < 2; k++) {
        const wy = py + ts * (0.3 + 0.4 * k), wx = px + ts * (0.15 + 0.5 * ((ph + k * 0.5) % 1) * 0.7);
        ctx.moveTo(wx, wy); ctx.quadraticCurveTo(wx + ts * 0.08, wy - ts * 0.07, wx + ts * 0.16, wy);
      }
      ctx.stroke();
    }
    // land tiles
    for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
      const tile = s.map[y * GRID_W + x];
      if (tile.t === 'sea' || tile.t === 'river') continue;
      const px = this.ox + x * ts, py = this.oy + y * ts;
      const pal = LAND[tile.t] || LAND.grass;
      rrect(ctx, px + 1.5, py + 1.5, ts - 3, ts - 3, ts * 0.22);
      ctx.fillStyle = pal[se]; ctx.fill();
      if (tile.burnt && s.hour - tile.burnt < 24 * 12) { ctx.fillStyle = `rgba(120,95,80,${0.35 * (1 - (s.hour - tile.burnt) / (24 * 12))})`; ctx.fill(); }
      this.decorate(ctx, tile, x, y, px, py, ts, se);
    }

    // night tint on the land
    const [rise, set] = SUN[se];
    const hf = t.hod + (ui.frac || 0);
    const dark = hf < rise - 1 || hf > set + 1 ? 1 : hf < rise + 1 ? (rise + 1 - hf) / 2 : hf > set - 1 ? (hf - (set - 1)) / 2 : 0;
    if (dark > 0) { ctx.fillStyle = `rgba(60,55,120,${0.26 * dark})`; ctx.fillRect(0, 0, this.w, this.h); }
    const heat = s.events.active.some((e) => e.type === 'heatwave');
    if (heat) { ctx.fillStyle = `rgba(255,150,90,${0.08 + 0.03 * Math.sin(now / 500)})`; ctx.fillRect(0, 0, this.w, this.h); }

    // forecast circles and active regional disasters (under buildings)
    for (const ev of s.events.scheduled) if (ev.region && EVENTS[ev.type].warn) this.regionMarker(ctx, ev, now, (ev.start - s.hour) / 24);
    for (const ev of s.events.active) {
      if (!ev.region) continue;
      const c = this.tileCenter(ev.region.x, ev.region.y), r = (ev.region.r + 0.5) * ts;
      const g = ctx.createRadialGradient(c.x, c.y, r * 0.2, c.x, c.y, r);
      if (ev.type === 'storm') { g.addColorStop(0, 'rgba(110,100,140,0.35)'); g.addColorStop(1, 'rgba(110,100,140,0)'); }
      else { g.addColorStop(0, 'rgba(255,130,80,0.38)'); g.addColorStop(1, 'rgba(255,130,80,0)'); }
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.fill();
    }

    // blackout: which towns are dark this hour
    const last = s.last;
    const shortFrac = last && last.demand > 0 ? last.short / last.demand : 0;
    const nDark = shortFrac > 0.005 ? Math.max(1, Math.round(shortFrac * s.towns.length * 1.5)) : 0;
    const darkIds = new Set([...s.towns].sort((a, b) => ((a.id * 7 + t.day) % 13) - ((b.id * 7 + t.day) % 13)).slice(0, nDark).map((w) => w.id));
    this.darkTowns = darkIds;

    // towns
    for (const town of s.towns) {
      const c = this.tileCenter(town.x, town.y);
      rrect(ctx, c.x - ts / 2 + 1.5, c.y - ts / 2 + 1.5, ts - 3, ts - 3, ts * 0.22);
      ctx.fillStyle = darkIds.has(town.id) ? 'rgba(90,80,110,0.25)' : 'rgba(255,248,235,0.55)'; ctx.fill();
      drawTown(ctx, town, c.x, c.y, ts, { lit: dark > 0.3, dark: darkIds.has(town.id), t: now });
    }
    // pulsing "no power" badges on dark towns
    for (const town of s.towns) {
      if (!darkIds.has(town.id)) continue;
      const c = this.tileCenter(town.x, town.y);
      const bx = c.x + ts * 0.3, by = c.y - ts * 0.3, br = ts * (0.2 + 0.025 * Math.sin(now / 150));
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fillStyle = '#ec7c7c'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.beginPath(); // little lightning bolt
      ctx.moveTo(bx + br * 0.15, by - br * 0.6); ctx.lineTo(bx - br * 0.35, by + br * 0.1); ctx.lineTo(bx, by + br * 0.1);
      ctx.lineTo(bx - br * 0.15, by + br * 0.6); ctx.lineTo(bx + br * 0.35, by - br * 0.1); ctx.lineTo(bx, by - br * 0.1); ctx.closePath();
      ctx.fillStyle = '#fff'; ctx.fill();
    }

    // plants
    for (const p of s.plants) {
      const c = this.tileCenter(p.x, p.y);
      const cap = capOf(p);
      const frac = p.out > 0 ? p.out / cap : 0;
      if (p.type === 'wind' || p.type === 'hydro') this.angles[p.id] = ((this.angles[p.id] || hash(p.x, p.y) * 6) + dt * (p.type === 'wind' ? 0.0005 + 0.009 * frac : 0.003 * frac));
      drawPlant(ctx, {
        ...p, frac, angle: this.angles[p.id],
        chargeFrac: p.type === 'battery' ? p.charge / energyOf(p) : undefined,
        progress: p.status === 'repairing' ? 1 - (p.until - s.hour) / 18 : p.progress,
        status: p.scramUntil > s.hour && p.status === 'on' ? 'off' : p.status,
      }, c.x, c.y + ts * 0.02, ts * 0.92, now);
    }

    // town names on top
    ctx.font = `800 ${Math.max(9, Math.round(ts * 0.2))}px ui-rounded, Nunito, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
    for (const town of s.towns) {
      const c = this.tileCenter(town.x, town.y);
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeText(town.name, c.x, c.y + ts * 0.47); ctx.fillStyle = darkIds.has(town.id) ? '#b54848' : '#574860';
      ctx.fillText(town.name, c.x, c.y + ts * 0.47);
    }

    // active weather effects on top
    for (const ev of s.events.active) {
      if (ev.type === 'storm') this.stormFx(ctx, ev, now);
      if (ev.type === 'wildfire') this.fireFx(ctx, ev, now);
    }
    if (s.events.active.some((e) => e.type === 'coldsnap') || (se === 3 && s.weather.cloud > 0.7)) this.snowFx(ctx, now, s.events.active.some((e) => e.type === 'coldsnap') ? 1 : 0.35);

    // hover / build ghost / selection
    if (ui.selected) this.outline(ctx, ui.selected.x, ui.selected.y, '#e0789f', 3 + Math.sin(now / 200));
    if (ui.hover) {
      const { x, y } = ui.hover;
      if (ui.buildType) {
        const ok = ui.canBuild?.ok;
        const px = this.ox + x * ts, py = this.oy + y * ts;
        rrect(ctx, px + 1.5, py + 1.5, ts - 3, ts - 3, ts * 0.22);
        ctx.fillStyle = ok ? 'rgba(143,211,199,0.45)' : 'rgba(236,124,124,0.35)'; ctx.fill();
        ctx.globalAlpha = ok ? 0.75 : 0.35;
        drawPlant(ctx, { type: ui.buildType, status: 'on', frac: 0.6, angle: now / 300, health: 100, chargeFrac: 0.5 }, px + ts / 2, py + ts / 2, ts * 0.92, now);
        ctx.globalAlpha = 1;
        this.outline(ctx, x, y, ok ? '#5fb5a6' : '#ec7c7c', 2.5);
      } else this.outline(ctx, x, y, 'rgba(255,255,255,0.95)', 2.5);
    }
    ctx.restore();
  }

  decorate(ctx, tile, x, y, px, py, ts, se) {
    const u = ts / 100;
    if (tile.t === 'hill') {
      ctx.fillStyle = ['#a0d08a', '#b1cf7c', '#c4c784', '#cfdcdd'][se];
      ctx.beginPath(); ctx.ellipse(px + ts * 0.36, py + ts * 0.7, ts * 0.3, ts * 0.22, 0, Math.PI, 0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(px + ts * 0.66, py + ts * 0.62, ts * 0.24, ts * 0.26, 0, Math.PI, 0); ctx.fill();
      if (se === 3) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(px + ts * 0.66, py + ts * 0.4, ts * 0.1, ts * 0.06, 0, Math.PI, 0); ctx.fill(); }
    } else if (tile.t === 'forest') {
      const spots = [[0.3, 0.38], [0.68, 0.34], [0.5, 0.68], [0.25, 0.74], [0.78, 0.72]];
      for (let i = 0; i < spots.length; i++) {
        if (i > 2 && hash(x, y, i) < 0.4) continue;
        const [fx, fy] = spots[i];
        const cx = px + ts * fx, cy = py + ts * fy, r = ts * (0.15 + 0.04 * hash(x, y, i + 9));
        ctx.fillStyle = '#b08a6a'; ctx.fillRect(cx - u * 2.5, cy, u * 5, r * 0.9);
        ctx.fillStyle = TREE[se]; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = TREE2[se]; ctx.beginPath(); ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.45, 0, Math.PI * 2); ctx.fill();
        if (se === 3) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, cy - r * 0.5, r * 0.55, Math.PI, 0); ctx.fill(); }
      }
    } else {
      // little flowers / tufts / leaves / snow
      for (let i = 0; i < 3; i++) {
        if (hash(x, y, i) < 0.45) continue;
        const fx = px + ts * (0.2 + 0.6 * hash(x, y, i + 3)), fy = py + ts * (0.2 + 0.6 * hash(x, y, i + 6));
        const col = se === 0 ? ['#f9b4cf', '#fff', '#ffd36e'][i] : se === 1 ? '#a6d67a' : se === 2 ? '#f0a066' : '#ffffff';
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(fx, fy, ts * 0.035, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (tile.coast && tile.t !== 'forest') {
      ctx.fillStyle = 'rgba(255,240,200,0.35)'; ctx.beginPath(); ctx.arc(px + ts * 0.85, py + ts * 0.18, ts * 0.06, 0, Math.PI * 2); ctx.fill();
    }
  }

  outline(ctx, x, y, color, w) {
    const ts = this.ts, px = this.ox + x * ts, py = this.oy + y * ts;
    rrect(ctx, px + 1.5, py + 1.5, ts - 3, ts - 3, ts * 0.22);
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
  }

  regionMarker(ctx, ev, now, days) {
    const c = this.tileCenter(ev.region.x, ev.region.y), r = (ev.region.r + 0.5) * this.ts;
    ctx.save();
    ctx.setLineDash([10, 8]); ctx.lineDashOffset = -now / 60; ctx.lineWidth = 3;
    ctx.strokeStyle = ev.type === 'storm' ? 'rgba(120,105,160,0.85)' : 'rgba(240,130,70,0.9)';
    ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = ev.type === 'storm' ? 'rgba(160,150,200,0.12)' : 'rgba(255,170,110,0.12)'; ctx.fill();
    ctx.setLineDash([]);
    const label = `${EVENTS[ev.type].name} in ${days < 1 ? Math.max(1, Math.round(days * 24)) + 'h' : days.toFixed(1) + 'd'}`;
    ctx.font = '800 12px ui-rounded, Nunito, system-ui, sans-serif';
    const w = ctx.measureText(label).width + 34;
    const lx = Math.max(4, Math.min(this.w - w - 4, c.x - w / 2)), ly = Math.max(4, c.y - r - 14);
    rrect(ctx, lx, ly, w, 24, 12); ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fill();
    drawEventIcon(ctx, ev.type, lx + 13, ly + 12, 20, now);
    ctx.fillStyle = '#574860'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(label, lx + 26, ly + 12.5);
    ctx.restore();
  }

  stormFx(ctx, ev, now) {
    const c = this.tileCenter(ev.region.x, ev.region.y), r = (ev.region.r + 0.5) * this.ts;
    ctx.save(); ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.clip();
    ctx.strokeStyle = 'rgba(120,160,220,0.55)'; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.beginPath();
    for (let i = 0; i < 70; i++) {
      const x = c.x - r + hash(i, 5) * 2 * r, y0 = c.y - r + (((now / 6) * (0.7 + hash(i, 6)) + hash(i, 7) * 2 * r) % (2 * r));
      ctx.moveTo(x, y0); ctx.lineTo(x - 4, y0 + 12);
    }
    ctx.stroke();
    const drift = (now / 40) % (2 * r);
    ctx.globalAlpha = 0.85;
    cloud(ctx, c.x - r + drift, c.y - r * 0.55, this.ts / 60, '#b3adc4');
    cloud(ctx, c.x + r - drift * 0.7, c.y - r * 0.1, this.ts / 70, '#c4bfd3');
    if (Math.sin(now / 170) > 0.985) { ctx.fillStyle = 'rgba(255,255,230,0.35)'; ctx.fillRect(c.x - r, c.y - r, 2 * r, 2 * r); }
    ctx.restore();
  }
  fireFx(ctx, ev, now) {
    const ts = this.ts;
    for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
      if (!inRegion(ev.region, x, y) || hash(x, y, 77) < 0.55) continue;
      const c = this.tileCenter(x, y);
      ctx.globalAlpha = 0.85;
      flame(ctx, c.x - ts * 0.12, c.y + ts * 0.3, ts * 0.16, now + x * 97, '#ff8f6b');
      flame(ctx, c.x - ts * 0.12, c.y + ts * 0.3, ts * 0.09, now + x * 53, '#ffd36e');
      ctx.globalAlpha = 1;
    }
  }
  snowFx(ctx, now, amount) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const n = Math.round(this.flakes.length * amount);
    for (let i = 0; i < n; i++) {
      const f = this.flakes[i];
      const x = ((f.x * this.w + Math.sin(now / 900 + i) * 14) % this.w + this.w) % this.w;
      const y = (f.y * this.h + now * 0.03 * f.s) % this.h;
      ctx.beginPath(); ctx.arc(x, y, 1.6 + f.s * 1.6, 0, Math.PI * 2); ctx.fill();
    }
  }
}
