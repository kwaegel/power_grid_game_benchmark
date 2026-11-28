// Supply & demand strip: last 48 hours stacked by source, demand line over the top, gaps marked,
// and the forecast for the next 24 hours.
import type { Game } from '../sim/sim';
import { forecastStrip } from '../sim/forecastStrip';
import { TICKS_PER_DAY } from '../sim/params';

export const SOURCES: { key: string; name: string; col: string }[] = [
  { key: 'nuclear', name: 'Nuclear', col: '#c7b5f2' },
  { key: 'coal', name: 'Coal', col: '#a99cbc' },
  { key: 'hydro', name: 'Hydro', col: '#8ecfee' },
  { key: 'wind', name: 'Wind', col: '#a8e6cf' },
  { key: 'solar', name: 'Solar', col: '#ffe08a' },
  { key: 'gas', name: 'Gas', col: '#f7ad80' },
  { key: 'storage', name: 'Storage', col: '#e3b7ef' },
  { key: 'imports', name: 'Imports', col: '#d6d0de' },
];

const INK = '#4a4060';

export class StripView {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  getGame: () => Game;
  dpr = 1;
  hoverX: number | null = null;
  private cache: { tick: number; fc: ReturnType<typeof forecastStrip> } | null = null;

  constructor(canvas: HTMLCanvasElement, getGame: () => Game) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.getGame = getGame;
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
  }

  forecast() {
    const g = this.getGame();
    if (!this.cache || this.cache.tick !== g.state.tick) this.cache = { tick: g.state.tick, fc: forecastStrip(g, 24) };
    return this.cache.fc;
  }

  draw() {
    const g = this.getGame();
    const ctx = this.ctx;
    const r = this.canvas.getBoundingClientRect();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const W = r.width, H = r.height;
    ctx.clearRect(0, 0, W, H);
    const ff = getComputedStyle(document.body).fontFamily;
    const hist = g.state.history;
    const fc = this.forecast();
    const L = 54, R = 236, T = 26, B = 22;
    const pw = W - L - R, ph = H - T - B;
    const slots = 72;
    const bw = pw / slots;
    let maxV = 100;
    for (const h of hist) maxV = Math.max(maxV, h.demand, Object.values(h.bySource).reduce((a, b) => a + Math.max(0, b), 0) + h.charge);
    for (const f of fc) maxV = Math.max(maxV, f.demand * 1.1);
    const demandTop = maxV;
    for (const f of fc) maxV = Math.max(maxV, Math.min(demandTop * 1.5, (f.firm + f.wind + f.solar + f.imports) * 1.05));
    maxV = Math.ceil(maxV / 100) * 100;
    const yv = (v: number) => T + ph - (v / maxV) * ph;

    // title
    ctx.fillStyle = INK;
    ctx.font = `800 13px ${ff}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('Supply & demand: last 48 hours and the next 24', L, 13);
    // grid
    ctx.strokeStyle = '#efe5d6';
    ctx.lineWidth = 1;
    ctx.font = `600 11px ${ff}`;
    ctx.fillStyle = '#8b819b';
    ctx.textAlign = 'right';
    for (let v = 0; v <= maxV; v += maxV / 4) {
      ctx.beginPath(); ctx.moveTo(L, yv(v)); ctx.lineTo(L + pw, yv(v)); ctx.stroke();
      ctx.fillText(`${Math.round(v)}`, L - 6, yv(v));
    }
    ctx.save();
    ctx.translate(12, T + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('MW', 0, 0); ctx.restore();

    // history bars (right-aligned to "now")
    const off = 48 - hist.length;
    hist.forEach((h, i) => {
      const x = L + (off + i) * bw;
      let acc = 0;
      for (const s of SOURCES) {
        const v = Math.max(0, h.bySource[s.key] ?? 0);
        if (v <= 0) continue;
        ctx.fillStyle = s.col;
        ctx.fillRect(x, yv(acc + v), bw + 0.5, yv(acc) - yv(acc + v));
        acc += v;
      }
      // what went into storage or out of the valley is drawn as paler bands at the top: the
      // supply stack minus these equals what our customers used
      const extra = h.charge + h.exports;
      if (extra > 1) {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fillRect(x, yv(acc), bw + 0.5, yv(acc - extra) - yv(acc));
      }
      if (h.unserved > 0.5) {
        // gap marked between served and demand
        const y0 = yv(h.demand), hh = yv(h.demand - h.unserved) - yv(h.demand);
        ctx.fillStyle = 'rgba(224,95,108,0.35)';
        ctx.fillRect(x, y0, bw + 0.5, hh);
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y0, bw + 0.5, hh); ctx.clip();
        ctx.strokeStyle = '#e05f6c'; ctx.lineWidth = 2;
        for (let k = -hh; k < bw + hh; k += 6) { ctx.beginPath(); ctx.moveTo(x + k, y0 + hh); ctx.lineTo(x + k + hh, y0); ctx.stroke(); }
        ctx.restore();
        ctx.strokeStyle = '#e05f6c';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 0.5, yv(h.demand), bw - 0.5, yv(h.demand - h.unserved) - yv(h.demand));
      }
    });
    // demand line (history)
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    hist.forEach((h, i) => {
      const x = L + (off + i + 0.5) * bw;
      if (i === 0) ctx.moveTo(x, yv(h.demand)); else ctx.lineTo(x, yv(h.demand));
    });
    ctx.stroke();

    // forecast region
    const nowX = L + 48 * bw;
    ctx.fillStyle = 'rgba(217,204,245,0.18)';
    ctx.fillRect(nowX, T, 24 * bw, ph);
    fc.forEach((f, i) => {
      const x = nowX + i * bw;
      ctx.fillStyle = 'rgba(168,230,207,0.55)';
      ctx.fillRect(x, yv(f.wind), bw + 0.5, yv(0) - yv(f.wind));
      ctx.fillStyle = 'rgba(255,224,138,0.6)';
      ctx.fillRect(x, yv(f.wind + f.solar), bw + 0.5, yv(f.wind) - yv(f.wind + f.solar));
    });
    // available capacity line (firm + renewables + imports)
    ctx.strokeStyle = '#4fb28c';
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    fc.forEach((f, i) => {
      const x = nowX + (i + 0.5) * bw;
      const v = Math.min(maxV, f.firm + f.wind + f.solar + f.imports);
      if (i === 0) ctx.moveTo(x, yv(v)); else ctx.lineTo(x, yv(v));
    });
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    fc.forEach((f, i) => {
      const x = nowX + (i + 0.5) * bw;
      if (i === 0) ctx.moveTo(x, yv(f.demand)); else ctx.lineTo(x, yv(f.demand));
    });
    ctx.stroke();
    ctx.setLineDash([]);
    // tight forecast hours
    fc.forEach((f, i) => {
      if (f.demand > f.firm + f.wind + f.solar + f.imports) {
        ctx.fillStyle = 'rgba(255,128,128,0.35)';
        ctx.fillRect(nowX + i * bw, T, bw + 0.5, ph);
      }
    });
    // now marker
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(nowX, T - 4); ctx.lineTo(nowX, T + ph); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.font = `800 11px ${ff}`;
    ctx.fillText('now', nowX, T + ph + 11);
    ctx.font = `600 11px ${ff}`;
    ctx.fillStyle = '#8b819b';
    const tNow = g.state.tick;
    for (let k = -48; k <= 24; k += 6) {
      if (k === 0) continue;
      const h = (((tNow + k) % TICKS_PER_DAY) + TICKS_PER_DAY) % TICKS_PER_DAY;
      ctx.fillText(`${String(h).padStart(2, '0')}:00`, nowX + k * bw, T + ph + 11);
    }
    ctx.fillText('forecast', nowX + 12 * bw, T + 8);
    ctx.strokeStyle = '#d8ccb8';
    ctx.lineWidth = 2;
    ctx.strokeRect(L, T, pw, ph);

    // legend
    let ly = T;
    ctx.textAlign = 'left';
    ctx.font = `700 11.5px ${ff}`;
    const lx = L + pw + 16;
    const col2 = lx + 88;
    SOURCES.forEach((s, i) => {
      const x = i < 4 ? lx : col2;
      const y = ly + (i % 4) * 16;
      ctx.fillStyle = s.col;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.fillRect(x, y + 2, 12, 12);
      ctx.strokeRect(x, y + 2, 12, 12);
      ctx.fillStyle = INK;
      ctx.fillText(s.name, x + 17, y + 8);
    });
    ly += 4 * 16 + 4;
    const leg = (y: number, draw: () => void, txt: string) => {
      draw();
      ctx.fillStyle = INK;
      ctx.fillText(txt, lx + 30, y);
    };
    leg(ly + 6, () => { ctx.strokeStyle = INK; ctx.lineWidth = 2.5; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(lx, ly + 6); ctx.lineTo(lx + 24, ly + 6); ctx.stroke(); }, 'Demand (- - forecast)');
    leg(ly + 22, () => { ctx.strokeStyle = '#4fb28c'; ctx.lineWidth = 2; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(lx, ly + 22); ctx.lineTo(lx + 24, ly + 22); ctx.stroke(); ctx.setLineDash([]); }, 'Expected capacity');
    leg(ly + 38, () => { ctx.fillStyle = 'rgba(255,128,128,0.55)'; ctx.fillRect(lx, ly + 32, 24, 12); }, 'Unserved / risk');
    leg(ly + 54, () => { ctx.fillStyle = '#c9c0d6'; ctx.fillRect(lx, ly + 48, 24, 12); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(lx, ly + 48, 24, 12); }, 'Exported / stored');

    // hover readout
    if (this.hoverX !== null && this.hoverX >= L && this.hoverX < L + pw) {
      const i = Math.floor((this.hoverX - L) / bw);
      ctx.strokeStyle = 'rgba(74,64,96,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L + (i + 0.5) * bw, T); ctx.lineTo(L + (i + 0.5) * bw, T + ph); ctx.stroke();
    }
  }

  /** Text for the hover tooltip at canvas x. */
  hoverInfo(x: number): string | null {
    const g = this.getGame();
    const r = this.canvas.getBoundingClientRect();
    const L = 54, R = 236;
    const pw = r.width - L - R;
    const bw = pw / 72;
    if (x < L || x >= L + pw) return null;
    const i = Math.floor((x - L) / bw);
    const hist = g.state.history;
    if (i < 48) {
      const h = hist[i - (48 - hist.length)];
      if (!h) return null;
      const hr = h.t % 24;
      const parts = SOURCES.filter((s) => (h.bySource[s.key] ?? 0) > 0.5).map((s) => `<tr><td>${s.name}</td><td class="num">${Math.round(h.bySource[s.key])} MW</td></tr>`).join('');
      return `<b>${String(hr).padStart(2, '0')}:00</b> (${48 - i} h ago)<table>${parts}<tr><td><b>Demand</b></td><td class="num"><b>${Math.round(h.demand)} MW</b></td></tr>${h.charge > 1 ? `<tr><td>Charging storage</td><td class="num">${Math.round(h.charge)} MW</td></tr>` : ''}${h.exports > 1 ? `<tr><td>Exports</td><td class="num">${Math.round(h.exports)} MW</td></tr>` : ''}${h.unserved > 0.5 ? `<tr><td class="badtxt"><b>Unserved</b></td><td class="num badtxt"><b>${Math.round(h.unserved)} MW</b></td></tr>` : ''}${h.spill > 1 ? `<tr><td>Wasted (must-run)</td><td class="num">${Math.round(h.spill)} MW</td></tr>` : ''}</table>`;
    }
    const f = this.forecast()[i - 48];
    if (!f) return null;
    const hr = f.t % 24;
    return `<b>${String(hr).padStart(2, '0')}:00</b> forecast (+${i - 47} h)<table><tr><td>Demand</td><td class="num">${Math.round(f.demand)} MW</td></tr><tr><td>Wind</td><td class="num">${Math.round(f.wind)} MW</td></tr><tr><td>Solar</td><td class="num">${Math.round(f.solar)} MW</td></tr><tr><td>Other plant up</td><td class="num">${Math.round(f.firm)} MW</td></tr><tr><td>Imports</td><td class="num">${Math.round(f.imports)} MW</td></tr></table>`;
  }
}
