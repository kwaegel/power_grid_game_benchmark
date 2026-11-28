// The valley map: nodes, lines, plants as little characters, and weather. Canvas 2D, all drawn in code.
import type { Game } from '../sim/sim';
import { NODES, nodeDef, distKm } from '../sim/map';
import type { NodeDef } from '../sim/map';
import type { Line, Unit } from '../sim/state';
import { P, PLANTS } from '../sim/params';
import { hourOf, seasonIdx, windAt, isFlooded } from '../sim/model';
import { lineUsable } from '../sim/dispatch';

const INK = '#4a4060';
const W_KM = 100, H_KM = 62;

export type Selection = { kind: 'node'; id: string } | { kind: 'line'; id: string } | null;

function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }
function mix(c1: number[], c2: number[], t: number) { return c1.map((v, i) => Math.round(lerp(v, c2[i], t))); }
const MINT = [143, 220, 188], PEACH = [255, 196, 154], CORAL = [255, 128, 128];
export function loadColour(f: number): string {
  const c = f < 0.6 ? MINT : f < 0.85 ? mix(MINT, PEACH, (f - 0.6) / 0.25) : mix(PEACH, CORAL, Math.min(1, (f - 0.85) / 0.13));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

const PLOT_OFFSETS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-34, 0], [34, 0]],
  3: [[-42, 10], [42, 10], [0, -30]],
};

interface QueuedLabel { x: number; y: number; name: string; sub: string; hov: boolean; alert: boolean; prio: number }

export class MapView {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  getGame: () => Game;
  selected: Selection = null;
  hover: Selection = null;
  lineFrom: string | null = null;
  scale = 1; // min of the two axis scales (px per km)
  scaleX = 1;
  scaleY = 1;
  /** art scale for node drawings: shrinks with the map so icons don't pile up */
  k = 1;
  private labels: QueuedLabel[] = [];
  ox = 0;
  oy = 0;
  dpr = 1;
  private clouds: { x: number; y: number; s: number; v: number }[] = [];
  private snow: { x: number; y: number; v: number }[] = [];

  constructor(canvas: HTMLCanvasElement, getGame: () => Game) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.getGame = getGame;
    for (let i = 0; i < 10; i++) this.clouds.push({ x: Math.random(), y: 0.05 + Math.random() * 0.8, s: 0.6 + Math.random() * 0.8, v: 0.6 + Math.random() * 0.6 });
    for (let i = 0; i < 160; i++) this.snow.push({ x: Math.random(), y: Math.random(), v: 0.3 + Math.random() * 0.7 });
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    // Fill the canvas: each axis gets its own scale (within a 25% aspect tolerance), leaving a band
    // at the bottom for the advisor.
    const padX = 56, padTop = 44, padBot = 112;
    let sxk = (r.width - padX * 2) / W_KM;
    let syk = (r.height - padTop - padBot) / H_KM;
    if (sxk > syk * 1.25) sxk = syk * 1.25;
    if (syk > sxk * 1.25) syk = sxk * 1.25;
    this.scaleX = sxk;
    this.scaleY = syk;
    this.scale = Math.min(sxk, syk);
    this.k = Math.max(0.62, Math.min(1, this.scale / 10.5));
    this.ox = (r.width - W_KM * sxk) / 2;
    this.oy = padTop + (r.height - padTop - padBot - H_KM * syk) / 2;
  }

  sx(x: number) { return this.ox + x * this.scaleX; }
  sy(y: number) { return this.oy + y * this.scaleY; }

  /** Offset of a town's own plot from the town centre (in unscaled art units). */
  private townPlotOffset(n: NodeDef): [number, number] {
    const houses = (n.basePeak ?? 40) > 100 ? 5 : (n.basePeak ?? 40) > 60 ? 4 : 3;
    return [houses * 8.5 + 30, -2];
  }

  visibleNodes(): NodeDef[] {
    const s = this.getGame().state;
    return NODES.filter((n) => !n.future || s.consumers.find((c) => c.id === n.id)?.active || s.requests.some((r) => r.node === n.id && r.decision === 'accept'));
  }

  plotPos(n: NodeDef, i: number): [number, number] {
    const x = this.sx(n.x), y = this.sy(n.y);
    const k = this.k;
    if (n.kind === 'town') { const o = this.townPlotOffset(n); return [x + o[0] * k, y + o[1] * k]; }
    const offs = PLOT_OFFSETS[n.plots] ?? PLOT_OFFSETS[1];
    const o = offs[i] ?? [0, 0];
    return [x + o[0] * k, y + o[1] * k];
  }

  hit(px: number, py: number): Selection {
    for (const n of this.visibleNodes()) {
      const d = Math.hypot(px - this.sx(n.x), py - this.sy(n.y));
      const r = (n.kind === 'site' ? 58 : n.kind === 'town' ? 44 : 28) * this.k;
      if (d < r) return { kind: 'node', id: n.id };
    }
    const s = this.getGame().state;
    let best: { id: string; d: number } | null = null;
    for (const l of s.lines) {
      const a = nodeDef(l.a), b = nodeDef(l.b);
      const x1 = this.sx(a.x), y1 = this.sy(a.y), x2 = this.sx(b.x), y2 = this.sy(b.y);
      const t = Math.max(0, Math.min(1, ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2)));
      const d = Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
      if (d < 9 && (!best || d < best.d)) best = { id: l.id, d };
    }
    return best ? { kind: 'line', id: best.id } : null;
  }

  // ---------------------------------------------------------------- drawing
  draw(time: number) {
    const g = this.getGame();
    const ctx = this.ctx;
    const r = this.canvas.getBoundingClientRect();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const W = r.width, H = r.height;
    const t = g.state.tick;
    g.world.ensure(t + 1);
    const temp = g.world.temp[t];
    const cloud = g.world.cloud[t];
    const wind = g.world.wind[t];
    const sIdx = seasonIdx(t);

    this.drawGround(W, H, sIdx, temp);
    this.drawRiverCoast(time, g);
    // lines
    for (const l of g.state.lines) this.drawLine(l, time);
    // nodes
    this.labels = [];
    for (const n of this.visibleNodes()) {
      // node art is drawn around its centre and scaled with the map
      const x = this.sx(n.x), y = this.sy(n.y);
      ctx.save();
      ctx.translate(x, y); ctx.scale(this.k, this.k); ctx.translate(-x, -y);
      this.drawNode(n, time);
      ctx.restore();
    }
    // wildfire
    for (const e of g.world.eventsAt(t)) {
      if (e.kind === 'wildfire') this.drawFire(this.sx(e.x!), this.sy(e.y!), (e.r ?? 10) * this.scale, time);
    }
    // weather on top
    this.drawWeather(W, H, time, cloud, wind, temp, g);
    this.drawNight(W, H, hourOf(t));
    // labels last, above weather, nudged apart where they would overlap
    this.flushLabels();
    // line-building mode
    if (this.lineFrom) this.drawLineMode();
    // selection ring
    if (this.selected?.kind === 'node') {
      const n = nodeDef(this.selected.id);
      ctx.strokeStyle = '#9b85d9';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(this.sx(n.x), this.sy(n.y), (n.kind === 'site' ? 70 : n.kind === 'town' ? 50 : 32) * this.k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private drawGround(W: number, H: number, sIdx: number, temp: number) {
    const ctx = this.ctx;
    const tops = ['#d9f2c4', '#e6f2b8', '#f2e3bd', '#e4eef0'];
    const bots = ['#c4e8ae', '#d3e8a0', '#e8d2a4', '#d5e4ea'];
    const grd = ctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, tops[sIdx]);
    grd.addColorStop(1, bots[sIdx]);
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);
    // soft hills
    const hills: [number, number, number][] = [[38, 4, 14], [72, 6, 16], [55, 12, 10], [12, 8, 12], [88, 12, 10]];
    for (const [x, y, rr] of hills) {
      ctx.fillStyle = sIdx === 3 ? 'rgba(255,255,255,0.55)' : 'rgba(150,190,130,0.35)';
      ctx.beginPath();
      ctx.ellipse(this.sx(x), this.sy(y), rr * this.scale, rr * this.scale * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // settled snow
    if (temp < 0) {
      ctx.fillStyle = `rgba(255,255,255,${Math.min(0.45, -temp * 0.05)})`;
      ctx.fillRect(0, 0, W, H);
    }
    // little trees for texture (fixed positions)
    for (let i = 0; i < 46; i++) {
      const x = ((i * 37.7) % 100), y = ((i * 23.3 + 7) % 60) + 1;
      if (NODES.some((n) => Math.hypot(n.x - x, n.y - y) < 7)) continue;
      const px = this.sx(x), py = this.sy(y);
      ctx.fillStyle = sIdx === 2 ? '#f0b680' : sIdx === 3 ? '#cfe0d8' : '#9fd39a';
      ctx.strokeStyle = 'rgba(74,64,96,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawRiverCoast(time: number, g: Game) {
    const ctx = this.ctx;
    const flood = g.world.eventsAt(g.state.tick).some((e) => e.kind === 'flood');
    const pts: [number, number][] = [[46, -2], [38, 7], [27, 10], [17, 14], [10, 22], [5, 34], [0, 44]];
    ctx.strokeStyle = '#8ecfee';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = (flood ? 18 : 10) * Math.max(0.6, this.scale / 9);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(this.sx(x), this.sy(y)) : ctx.moveTo(this.sx(x), this.sy(y))));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 14]);
    ctx.lineDashOffset = -time / 60;
    ctx.stroke();
    ctx.setLineDash([]);
    // coast
    const x0 = this.sx(97.5);
    ctx.fillStyle = '#a9dcf2';
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    for (let y = 0; y <= this.sy(62) + 200; y += 10) ctx.lineTo(x0 + Math.sin(y / 30 + time / 900) * 5, y);
    ctx.lineTo(4000, 4000);
    ctx.lineTo(4000, 0);
    ctx.fill();
  }

  private drawLine(l: Line, time: number) {
    const ctx = this.ctx;
    const g = this.getGame();
    const a = nodeDef(l.a), b = nodeDef(l.b);
    const x1 = this.sx(a.x), y1 = this.sy(a.y), x2 = this.sx(b.x), y2 = this.sy(b.y);
    const usable = lineUsable(g.state, l, g.state.tick);
    const load = Math.abs(l.flow) / l.mw;
    const w = 4 + Math.min(8, l.mw / 45);
    const sel = this.selected?.kind === 'line' && this.selected.id === l.id;
    const hov = this.hover?.kind === 'line' && this.hover.id === l.id;
    ctx.lineCap = 'round';
    // outline
    ctx.strokeStyle = sel ? '#9b85d9' : INK;
    ctx.lineWidth = w + (sel || hov ? 6 : 3.5);
    if (!usable) ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.strokeStyle = !usable ? (l.damaged ? '#cfc6d6' : '#ffb27a') : l.buried ? '#d7c3a8' : loadColour(load);
    ctx.lineWidth = w;
    ctx.stroke();
    ctx.setLineDash([]);
    if (l.buried) {
      ctx.strokeStyle = 'rgba(120,90,60,0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (usable) {
        ctx.strokeStyle = loadColour(load);
        ctx.lineWidth = w * 0.45;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
    // flow dots
    if (usable && Math.abs(l.flow) > 1) {
      const len = Math.hypot(x2 - x1, y2 - y1);
      const dir = l.flow > 0 ? 1 : -1;
      const speed = 0.02 + 0.06 * Math.min(1, load);
      const spacing = 22;
      const off = ((time * speed) % spacing + spacing) % spacing;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      for (let d = off; d < len; d += spacing) {
        const f = dir > 0 ? d / len : 1 - d / len;
        ctx.beginPath();
        ctx.arc(x1 + (x2 - x1) * f, y1 + (y2 - y1) * f, Math.max(1.8, w * 0.28), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (!usable) {
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      if (l.damaged) {
        const working = g.state.repairQueue.slice(0, g.state.crews).includes(l.id);
        if (working) this.drawCrew(mx + 14, my - 14, time);
        ctx.strokeStyle = '#e05f6c';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(mx - 7, my - 7); ctx.lineTo(mx + 7, my + 7);
        ctx.moveTo(mx + 7, my - 7); ctx.lineTo(mx - 7, my + 7);
        ctx.stroke();
      } else {
        this.badge(mx, my, l.offCause === 'squirrel' ? 'S' : 'F', '#ffb27a');
      }
    }
  }

  private drawCrew(x: number, y: number, time: number) {
    const ctx = this.ctx;
    const bob = Math.sin(time / 200) * 1.5;
    ctx.fillStyle = '#ffe08a';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    this.rr(x - 13, y - 8 + bob, 26, 14, 5);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.arc(x - 7, y + 7 + bob, 3.5, 0, 7); ctx.arc(x + 7, y + 7 + bob, 3.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff9f6b';
    ctx.fillRect(x - 2, y - 13 + bob, 4, 5);
  }

  private drawFire(x: number, y: number, r: number, time: number) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(255,140,90,0.15)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    for (let i = 0; i < 5; i++) {
      const a = i * 1.3, fx = x + Math.cos(a) * r * 0.4, fy = y + Math.sin(a) * r * 0.3;
      const h = 12 + Math.sin(time / 120 + i) * 4;
      ctx.fillStyle = i % 2 ? '#ffb27a' : '#ff8a8a';
      ctx.beginPath();
      ctx.moveTo(fx - 6, fy); ctx.quadraticCurveTo(fx, fy - h * 1.6, fx + 6, fy); ctx.closePath();
      ctx.fill();
    }
  }

  private drawNode(n: NodeDef, time: number) {
    const g = this.getGame();
    const s = g.state;
    const x = this.sx(n.x), y = this.sy(n.y);
    const ctx = this.ctx;
    const hov = this.hover?.kind === 'node' && this.hover.id === n.id;
    if (n.kind === 'town' || n.kind === 'factory') {
      const c = s.consumers.find((cc) => cc.id === n.id)!;
      const pending = !c.active;
      const frac = c.active && c.demand > 0 ? Math.max(0, Math.min(1, c.served / c.demand)) : 1;
      if (n.kind === 'town') this.drawTown(x, y, frac, time, pending, n.basePeak ?? 40);
      else this.drawFactory(x, y, frac, time, pending, c.interruptible);
      if (n.kind === 'town' && n.plots) {
        const u = s.units.find((uu) => uu.node === n.id && uu.status !== 'retired');
        const o = this.townPlotOffset(n);
        const px = x + o[0], py = y + o[1];
        if (u) this.drawUnit(u, px, py, time);
        else if (!pending) this.drawPlot(px, py, true);
      }
      this.label(x, y + 24, n.name, pending ? 'joining soon' : `${Math.round(c.demand)} MW`, hov, frac < 0.98 && !pending);
      return;
    }
    if (n.kind === 'junction') {
      ctx.fillStyle = '#ece6fb';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      this.rr(x - 15, y - 15, 30, 30, 9);
      ctx.fill(); ctx.stroke();
      this.bolt(x, y, 8);
      this.label(x, y + 22, n.name, '', hov, false);
      return;
    }
    if (n.kind === 'interconnector') {
      const avail = g.world.neighbour(s.tick).avail;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.fillStyle = '#dcd6e6';
      ctx.beginPath();
      ctx.moveTo(x - 12, y + 18); ctx.lineTo(x, y - 22); ctx.lineTo(x + 12, y + 18); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 14, y - 8); ctx.lineTo(x + 14, y - 8); ctx.stroke();
      const imp = g.last?.imports ?? 0, exp = g.last?.exports ?? 0;
      this.label(x + 6, y + 26, n.name, imp > 1 ? `importing ${Math.round(imp)} MW` : exp > 1 ? `exporting ${Math.round(exp)} MW` : `${Math.round(avail * P.interconnectorMW)} MW available`, hov, avail < 0.5);
      return;
    }
    // site
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.strokeStyle = 'rgba(74,64,96,0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y + 2, 68, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    this.traitIcon(n, x - 60, y - 36);
    const units = s.units.filter((u) => u.node === n.id && u.status !== 'retired');
    for (let i = 0; i < n.plots; i++) {
      const o = (PLOT_OFFSETS[n.plots] ?? PLOT_OFFSETS[1])[i] ?? [0, 0];
      const px = x + o[0], py = y + o[1];
      if (units[i]) this.drawUnit(units[i], px, py, time);
      else this.drawPlot(px, py, false);
    }
    const flooded = isFlooded(s, g.world, n.id, s.tick);
    this.label(x, y + 50, n.name, flooded ? 'flooded!' : n.traits.join(' · '), hov, flooded);
  }

  private traitIcon(n: NodeDef, x: number, y: number) {
    const ctx = this.ctx;
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    if (n.traits.includes('ridge') || n.traits.includes('hill')) {
      ctx.fillStyle = '#c9e8a8';
      ctx.beginPath(); ctx.moveTo(x - 8, y + 6); ctx.lineTo(x, y - 6); ctx.lineTo(x + 8, y + 6); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    if (n.traits.includes('river') || n.traits.includes('coast')) {
      ctx.strokeStyle = '#5bb6e0';
      ctx.beginPath(); ctx.moveTo(x + 6, y + 10);
      for (let i = 0; i < 3; i++) ctx.quadraticCurveTo(x + 9 + i * 6, y + 5, x + 12 + i * 6, y + 10);
      ctx.stroke();
    }
    if (n.traits.includes('plain')) {
      ctx.fillStyle = '#ffe08a';
      ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); ctx.stroke();
    }
  }

  private drawPlot(x: number, y: number, small: boolean) {
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(74,64,96,0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    const s = small ? 18 : 22;
    this.rr(x - s, y - s * 0.6, s * 2, s * 1.2, 8);
    ctx.fill(); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(74,64,96,0.45)';
    ctx.font = '700 16px ' + getComputedStyle(document.body).fontFamily;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('+', x, y + 1);
  }

  private drawTown(x: number, y: number, frac: number, time: number, pending: boolean, size: number) {
    const ctx = this.ctx;
    const n = size > 100 ? 5 : size > 60 ? 4 : 3;
    const roofs = ['#ff9fb0', '#ffc49a', '#c7b5f2', '#8ecfee', '#9fdcb8'];
    const walls = ['#fff4e0', '#fde9f0', '#eef6ff', '#f4ffef', '#fffbe0'];
    const dark = Math.round((1 - frac) * n);
    for (let i = 0; i < n; i++) {
      const hx = x + (i - (n - 1) / 2) * 17 + (i % 2) * 2, hy = y + (i % 2 ? 6 : -4);
      const isDark = i < dark;
      ctx.globalAlpha = pending ? 0.45 : 1;
      ctx.fillStyle = isDark ? '#b9b0c8' : walls[i];
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      this.rr(hx - 8, hy - 6, 16, 16, 4);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = isDark ? '#9d93b0' : roofs[i];
      ctx.beginPath(); ctx.moveTo(hx - 11, hy - 5); ctx.lineTo(hx, hy - 16); ctx.lineTo(hx + 11, hy - 5); ctx.closePath();
      ctx.fill(); ctx.stroke();
      // window
      if (isDark) {
        ctx.fillStyle = '#5d5470';
        ctx.fillRect(hx - 4, hy - 1, 8, 7);
        // candle
        const fl = 1 + Math.sin(time / 90 + i * 2) * 0.3;
        ctx.fillStyle = '#ffd27a';
        ctx.beginPath(); ctx.ellipse(hx, hy + 1, 1.6, 2.6 * fl, 0, 0, 7); ctx.fill();
      } else {
        ctx.fillStyle = '#ffe36e';
        ctx.fillRect(hx - 4, hy - 1, 8, 7);
        ctx.fillStyle = 'rgba(255,227,110,0.25)';
        ctx.beginPath(); ctx.arc(hx, hy + 2, 9, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (dark > 0) {
      ctx.fillStyle = INK;
      ctx.font = '800 13px ' + getComputedStyle(document.body).fontFamily;
      const zz = (time / 600) % 1;
      ctx.globalAlpha = 1 - zz;
      ctx.fillText('z', x + 24 + zz * 6, y - 18 - zz * 12);
      ctx.fillText('Z', x + 30 + zz * 8, y - 26 - zz * 14);
      ctx.globalAlpha = 1;
    }
  }

  private drawFactory(x: number, y: number, frac: number, time: number, pending: boolean, interruptible: boolean) {
    const ctx = this.ctx;
    ctx.globalAlpha = pending ? 0.45 : 1;
    const lit = frac > 0.98;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.fillStyle = lit ? '#e4dcf4' : '#b9b0c8';
    // chimney
    this.rr(x + 10, y - 26, 9, 22, 3);
    ctx.fill(); ctx.stroke();
    if (lit) this.puffs(x + 14, y - 30, time, 0.6, '#ffffff');
    ctx.beginPath();
    ctx.moveTo(x - 22, y + 12); ctx.lineTo(x - 22, y - 6); ctx.lineTo(x - 12, y - 14); ctx.lineTo(x - 12, y - 6);
    ctx.lineTo(x - 2, y - 14); ctx.lineTo(x - 2, y - 6); ctx.lineTo(x + 22, y - 6); ctx.lineTo(x + 22, y + 12); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = lit ? '#ffe36e' : '#5d5470';
    for (let i = 0; i < 3; i++) ctx.fillRect(x - 16 + i * 12, y, 7, 6);
    if (interruptible) this.badge(x - 24, y - 18, 'i', '#d9ccf5');
    ctx.globalAlpha = 1;
  }

  drawUnit(u: Unit, x: number, y: number, time: number) {
    const ctx = this.ctx;
    const g = this.getGame();
    const t = g.state.tick;
    const spec = PLANTS[u.type];
    const out = u.output;
    const load = u.mw ? Math.max(0, out) / u.mw : 0;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    if (u.status === 'building') {
      ctx.setLineDash([4, 3]);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      this.rr(x - 20, y - 14, 40, 28, 8);
      ctx.fill(); ctx.stroke();
      ctx.setLineDash([]);
      // scaffold
      ctx.beginPath();
      ctx.moveTo(x - 14, y + 12); ctx.lineTo(x - 14, y - 10); ctx.moveTo(x + 14, y + 12); ctx.lineTo(x + 14, y - 10);
      ctx.moveTo(x - 14, y); ctx.lineTo(x + 14, y); ctx.moveTo(x - 14, y + 10); ctx.lineTo(x + 14, y - 8);
      ctx.stroke();
      const p = 1 - u.buildLeft / Math.max(1, u.buildTotal);
      ctx.strokeStyle = '#8fdcbc';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x + 20, y - 14, 7, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.beginPath(); ctx.arc(x + 20, y - 14, 9.5, 0, 7); ctx.stroke();
      this.tinyText(x, y - 20, spec.name);
      return;
    }
    const down = u.status !== 'online' || t < u.tripUntil || t < u.maintUntil || isFlooded(g.state, g.world, u.node, t);
    const sleepy = down || load < 0.05;
    ctx.globalAlpha = u.status === 'mothballed' ? 0.5 : 1;
    switch (u.type) {
      case 'coal': {
        ctx.fillStyle = '#cfc4dc';
        this.rr(x + 6, y - 24, 9, 18, 3); ctx.fill(); ctx.stroke();
        this.rr(x - 18, y - 10, 36, 24, 9); ctx.fill(); ctx.stroke();
        if (!down && load > 0.05) this.puffs(x + 10, y - 28, time, load, '#f2eef7');
        this.face(x - 4, y + 2, sleepy || load > 0.85 ? 'sleepy' : 'calm');
        break;
      }
      case 'gas': {
        ctx.fillStyle = '#ffc9d6';
        ctx.beginPath(); ctx.arc(x, y, 14, 0, 7); ctx.fill(); ctx.stroke();
        if (!down && load > 0.05) {
          ctx.fillStyle = '#8ecfee';
          const h = 6 + load * 6 + Math.sin(time / 80) * 2;
          ctx.beginPath(); ctx.moveTo(x - 4, y - 14); ctx.quadraticCurveTo(x, y - 14 - h * 1.8, x + 4, y - 14); ctx.fill();
        }
        this.face(x, y + 1, sleepy ? 'sleepy' : 'happy');
        break;
      }
      case 'nuclear': {
        ctx.fillStyle = '#d9ccf5';
        ctx.beginPath();
        ctx.moveTo(x - 18, y + 14); ctx.quadraticCurveTo(x - 10, y - 2, x - 14, y - 18); ctx.lineTo(x + 14, y - 18);
        ctx.quadraticCurveTo(x + 10, y - 2, x + 18, y + 14); ctx.closePath(); ctx.fill(); ctx.stroke();
        if (!down) this.puffs(x, y - 22, time, Math.max(0.4, load), '#ffffff');
        this.face(x, y + 2, sleepy ? 'sleepy' : 'calm');
        break;
      }
      case 'hydro': {
        const lvl = u.energy ? u.stored / u.energy : 0;
        ctx.fillStyle = '#8ecfee';
        this.rr(x - 20, y - 14 + (1 - lvl) * 14, 40, 14 + lvl * 0 + 14 * lvl, 4); ctx.fill();
        ctx.fillStyle = '#e8e2d4';
        ctx.beginPath(); ctx.moveTo(x - 22, y + 2); ctx.quadraticCurveTo(x, y - 6, x + 22, y + 2); ctx.lineTo(x + 22, y + 14); ctx.lineTo(x - 22, y + 14); ctx.closePath();
        ctx.fill(); ctx.stroke();
        if (!down && load > 0.05) {
          ctx.strokeStyle = '#5bb6e0'; ctx.lineWidth = 3;
          ctx.setLineDash([4, 4]); ctx.lineDashOffset = -time / 40;
          ctx.beginPath(); ctx.moveTo(x, y + 14); ctx.lineTo(x, y + 22); ctx.stroke();
          ctx.setLineDash([]); ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
        }
        this.face(x, y + 7, sleepy ? 'sleepy' : 'happy');
        break;
      }
      case 'wind': {
        const v = windAt(g.world, u.node, t);
        const spin = down || load < 0.01 ? 0 : 0.002 + 0.01 * Math.min(1, v / 14);
        const ang = ((time * spin) % (Math.PI * 2));
        for (const dx of [-12, 12]) {
          const tx = x + dx, ty = y - 10;
          ctx.strokeStyle = INK; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx, y + 16); ctx.stroke();
          ctx.fillStyle = '#ffffff'; ctx.lineWidth = 2;
          for (let k = 0; k < 3; k++) {
            const a = ang + (k * Math.PI * 2) / 3 + dx;
            ctx.beginPath();
            ctx.ellipse(tx + Math.cos(a) * 8, ty + Math.sin(a) * 8, 8, 2.8, a, 0, 7);
            ctx.fill(); ctx.stroke();
          }
          ctx.fillStyle = load > 0.3 ? '#a8e6cf' : '#ffffff';
          ctx.beginPath(); ctx.arc(tx, ty, 4, 0, 7); ctx.fill(); ctx.stroke();
        }
        ctx.lineWidth = 2.5;
        if (load > 0.3) { ctx.strokeStyle = INK; ctx.beginPath(); ctx.arc(x, y + 6, 3, 0.2, Math.PI - 0.2); ctx.stroke(); }
        break;
      }
      case 'solar': {
        ctx.fillStyle = '#9ec9f0';
        for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
          ctx.save();
          ctx.translate(x - 15 + j * 15, y - 6 + i * 13);
          ctx.transform(1, 0, -0.35, 1, 0, 0);
          this.rr(-6, -5, 12, 10, 2); ctx.fill(); ctx.stroke();
          ctx.restore();
        }
        if (load > 0.2) {
          ctx.fillStyle = `rgba(255,240,170,${0.25 + 0.5 * load})`;
          ctx.beginPath(); ctx.arc(x + 12, y - 12, 5 + 2 * Math.sin(time / 300), 0, 7); ctx.fill();
        }
        break;
      }
      case 'battery': {
        const lvl = u.energy ? u.stored / u.energy : 0;
        ctx.fillStyle = '#ffffff';
        this.rr(x - 18, y - 11, 34, 22, 6); ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK; this.rr(x + 16, y - 4, 5, 8, 2); ctx.fill();
        ctx.fillStyle = lvl > 0.3 ? '#a8e6cf' : '#ffc49a';
        this.rr(x - 15, y - 8, 28 * lvl, 16, 4); ctx.fill();
        this.bolt(x - 1, y, 6, out < -1 ? '#4fb28c' : out > 1 ? '#e08a3c' : INK);
        break;
      }
      case 'pumped': {
        const lvl = u.energy ? u.stored / u.energy : 0;
        ctx.fillStyle = '#c4e6f6';
        ctx.beginPath(); ctx.ellipse(x - 8, y - 8, 14, 7, 0, 0, 7); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(x + 8, y + 9, 14, 7, 0, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#5bb6e0';
        ctx.beginPath(); ctx.ellipse(x - 8, y - 8, 12 * lvl, 5 * lvl, 0, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.ellipse(x + 8, y + 9, 12 * (1 - lvl), 5 * (1 - lvl), 0, 0, 7); ctx.fill();
        break;
      }
    }
    ctx.globalAlpha = 1;
    if (t < u.tripUntil) this.badge(x + 18, y - 16, '!', '#ff8a8a');
    else if (t < u.maintUntil) this.badge(x + 18, y - 16, 'M', '#ffe08a');
    else if (u.status === 'mothballed' || u.status === 'reactivating') this.badge(x + 18, y - 16, 'z', '#d9ccf5');
    else if (u.status === 'refurbishing') this.badge(x + 18, y - 16, 'R', '#ffe08a');
    if (u.winterised) this.badge(x - 20, y - 16, '*', '#e4f3fb');
  }

  private puffs(x: number, y: number, time: number, load: number, col: string) {
    const ctx = this.ctx;
    const n = 3;
    for (let i = 0; i < n; i++) {
      const ph = ((time / 1600 + i / n) % 1);
      const r = 3 + ph * 7 * (0.5 + load);
      ctx.globalAlpha = (1 - ph) * 0.9;
      ctx.fillStyle = col;
      ctx.strokeStyle = 'rgba(74,64,96,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x + ph * 10, y - ph * 18, r, 0, 7); ctx.fill(); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private face(x: number, y: number, mood: 'sleepy' | 'calm' | 'happy') {
    const ctx = this.ctx;
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineWidth = 2;
    if (mood === 'sleepy') {
      ctx.beginPath(); ctx.moveTo(x - 6, y - 2); ctx.lineTo(x - 2, y - 2); ctx.moveTo(x + 2, y - 2); ctx.lineTo(x + 6, y - 2); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(x - 4, y - 2, 1.6, 0, 7); ctx.arc(x + 4, y - 2, 1.6, 0, 7); ctx.fill();
    }
    ctx.beginPath();
    if (mood === 'happy') ctx.arc(x, y + 1, 3.2, 0.15, Math.PI - 0.15);
    else ctx.arc(x, y + 2, 2.2, 0.3, Math.PI - 0.3);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,150,170,0.6)';
    ctx.beginPath(); ctx.arc(x - 8, y + 2, 2.2, 0, 7); ctx.arc(x + 8, y + 2, 2.2, 0, 7); ctx.fill();
  }

  private bolt(x: number, y: number, s: number, col = '#ffd04d') {
    const ctx = this.ctx;
    ctx.fillStyle = col;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + s * 0.2, y - s); ctx.lineTo(x - s * 0.6, y + s * 0.15); ctx.lineTo(x - s * 0.05, y + s * 0.15);
    ctx.lineTo(x - s * 0.25, y + s); ctx.lineTo(x + s * 0.6, y - s * 0.2); ctx.lineTo(x + s * 0.05, y - s * 0.2); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }

  private badge(x: number, y: number, txt: string, col: string) {
    const ctx = this.ctx;
    ctx.fillStyle = col;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '800 11px ' + getComputedStyle(document.body).fontFamily;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, x, y + 0.5);
  }

  private tinyText(x: number, y: number, txt: string) {
    const ctx = this.ctx;
    ctx.fillStyle = INK;
    ctx.font = '700 10.5px ' + getComputedStyle(document.body).fontFamily;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, x, y);
  }

  /** Queue a label; (x, y) are in the current (possibly scaled) drawing frame. */
  private label(x: number, y: number, name: string, sub: string, hov: boolean, alert: boolean) {
    const m = this.ctx.getTransform();
    const p = new DOMPoint(x, y).matrixTransform(m);
    this.labels.push({ x: p.x / this.dpr, y: p.y / this.dpr, name, sub, hov, alert, prio: hov ? 2 : alert ? 1 : 0 });
  }

  private flushLabels() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const ls = this.labels.length ? this.measureLabels() : [];
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const hits = (r: { x: number; y: number; w: number; h: number }) => placed.find((q) => r.x < q.x + q.w + 3 && r.x + r.w + 3 > q.x && r.y < q.y + q.h + 2 && r.y + r.h + 2 > q.y);
    // important labels claim their spot first
    for (const l of [...ls].sort((a, b) => b.prio - a.prio)) {
      const r = { x: l.x - l.w / 2, y: l.y, w: l.w, h: l.h };
      for (let tries = 0; tries < 6; tries++) {
        const q = hits(r);
        if (!q) break;
        // move sideways away from the obstacle when it mostly overlaps horizontally, else down
        const dx = r.x + r.w / 2 < q.x + q.w / 2 ? q.x - (r.x + r.w) - 4 : q.x + q.w + 4 - r.x;
        const dy = q.y + q.h + 3 - r.y;
        if (Math.abs(dx) < dy * 1.6) r.x += dx; else r.y += dy;
      }
      placed.push(r);
      this.drawLabel(r.x + r.w / 2, r.y, l);
    }
  }

  private measureLabels() {
    const ctx = this.ctx;
    const ff = getComputedStyle(document.body).fontFamily;
    const fs = Math.max(0.85, this.k);
    return this.labels.map((l) => {
      ctx.font = `800 ${12.5 * fs}px ${ff}`;
      const w1 = ctx.measureText(l.name).width;
      ctx.font = `600 ${11 * fs}px ${ff}`;
      const w2 = l.sub ? ctx.measureText(l.sub).width : 0;
      return { ...l, w: Math.max(w1, w2) + 14 * fs, h: (l.sub ? 32 : 19) * fs };
    });
  }

  private drawLabel(x: number, y: number, l: QueuedLabel & { w: number; h: number }) {
    const ctx = this.ctx;
    const { name, sub, hov, alert, w, h } = l;
    const fs = Math.max(0.85, this.k);
    const ff = getComputedStyle(document.body).fontFamily;
    ctx.fillStyle = alert ? '#ffe3e3' : hov ? '#fffbe8' : 'rgba(255,255,255,0.88)';
    ctx.strokeStyle = alert ? '#e05f6c' : INK;
    ctx.lineWidth = hov ? 2.5 : 1.8;
    this.rr(x - w / 2, y, w, h, 8);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `800 ${12.5 * fs}px ${ff}`;
    ctx.fillText(name, x, y + 3 * fs);
    if (sub) {
      ctx.font = `600 ${11 * fs}px ${ff}`;
      ctx.fillStyle = alert ? '#c2414f' : '#6f6584';
      ctx.fillText(sub, x, y + 17 * fs);
    }
  }

  private drawWeather(W: number, H: number, time: number, cloud: number, wind: number, temp: number, g: Game) {
    const ctx = this.ctx;
    const n = Math.round(cloud * this.clouds.length);
    for (let i = 0; i < n; i++) {
      const c = this.clouds[i];
      const x = (((c.x + (time / 1000) * 0.004 * c.v * (1 + wind / 6)) % 1.2) - 0.1) * W;
      const y = c.y * H * 0.75;
      const s = c.s * (cloud > 0.75 ? 1.3 : 1);
      ctx.fillStyle = cloud > 0.8 ? 'rgba(225,222,235,0.5)' : 'rgba(255,255,255,0.5)';
      ctx.strokeStyle = 'rgba(74,64,96,0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 18 * s, 0, 7);
      ctx.arc(x + 20 * s, y - 8 * s, 22 * s, 0, 7);
      ctx.arc(x + 42 * s, y, 17 * s, 0, 7);
      ctx.fill();
    }
    // wind streaks
    if (wind > 9) {
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      const k = Math.min(14, Math.round((wind - 8) * 1.2));
      for (let i = 0; i < k; i++) {
        const y = ((i * 97) % 100) / 100 * H;
        const x = ((time * 0.25 * (wind / 10) + i * 211) % (W + 200)) - 100;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 20, y - 6, x + 44, y); ctx.stroke();
      }
    }
    // snow
    if (temp < 1 && cloud > 0.55) {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      for (const f of this.snow) {
        const y = ((f.y + time * 0.00005 * f.v * 2) % 1) * H;
        const x = ((f.x + Math.sin(time / 1000 + f.v * 10) * 0.01) % 1) * W;
        ctx.beginPath(); ctx.arc(x, y, 1.5 + f.v * 1.5, 0, 7); ctx.fill();
      }
    }
    // heat shimmer
    if (temp > 27) {
      ctx.strokeStyle = 'rgba(255,170,120,0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 12; i++) {
        const y = H * 0.15 + (i / 12) * H * 0.75;
        ctx.beginPath();
        for (let x = 0; x < W; x += 12) ctx.lineTo(x, y + Math.sin(x / 30 + time / 200 + i) * 3);
        ctx.stroke();
      }
    }
    void g;
  }

  private drawNight(W: number, H: number, hour: number) {
    const ctx = this.ctx;
    const dark = hour < 6 ? 1 : hour < 8 ? 1 - (hour - 6) / 2 : hour >= 20 ? Math.min(1, (hour - 19) / 2) : 0;
    if (dark <= 0) return;
    ctx.fillStyle = `rgba(60,60,120,${0.22 * dark})`;
    ctx.fillRect(0, 0, W, H);
  }

  private drawLineMode() {
    const ctx = this.ctx;
    const from = nodeDef(this.lineFrom!);
    for (const n of this.visibleNodes()) {
      if (n.id === from.id) continue;
      const d = distKm(n, from);
      if (d > P.lineRangeKm) continue;
      ctx.strokeStyle = 'rgba(155,133,217,0.9)';
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(this.sx(n.x), this.sy(n.y), 30, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private rr(x: number, y: number, w: number, h: number, r: number) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  }
}
