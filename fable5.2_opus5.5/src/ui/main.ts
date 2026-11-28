import './style.css';
import { Game, eventName } from '../sim/sim';
import type { Action } from '../sim/sim';
import { Runner } from '../sim/runner';
import type { Speed } from '../sim/runner';
import { deserialize, serialize, toSave } from '../sim/save';
import { MODES, P, PLANTS, CHARTER_YEARS, TICKS_PER_YEAR, SEASON_NAMES } from '../sim/params';
import type { Mode } from '../sim/params';
import { nodeDef } from '../sim/map';
import type { Notice } from '../sim/state';
import { MapView } from './mapView';
import type { Selection } from './mapView';
import { StripView, SOURCES } from './strip';
import { OTTER_SVG, TUTORIAL, escapeHtml } from './advisor';
import { dateText, shortDate, fmtM, perMWh, ledgerTable, logPanel, moneyPanel, newLineCost, outlookPanel, placePanel, whenText } from './panels';
import * as store from './storage';

type Tab = 'outlook' | 'place' | 'money' | 'log';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

class App {
  runner: Runner;
  map: MapView;
  strip: StripView;
  tab: Tab = 'outlook';
  bubble: { n: Notice; shownAt: number } | null = null;
  lastPanelHtml = '';
  lastTopHtml = '';
  lastAdvisorHtml = '';
  dragging = false;
  endShown = false;
  lastFrame = performance.now();
  tutorialOn = false;
  sawWarning = false;
  lineMw = 150;

  constructor() {
    this.runner = new Runner(Game.create(1, 'standard'));
    this.map = new MapView($('#map'), () => this.game);
    this.strip = new StripView($('#strip'), () => this.game);
    this.wire();
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
    this.startScreen();
  }

  get game() {
    return this.runner.game;
  }

  // ---------------------------------------------------------------- setup
  wire() {
    window.addEventListener('resize', () => this.resize());
    const mapEl = $('#map');
    mapEl.addEventListener('mousemove', (e) => {
      const r = mapEl.getBoundingClientRect();
      const h = this.map.hit(e.clientX - r.left, e.clientY - r.top);
      this.map.hover = h;
      mapEl.style.cursor = h ? 'pointer' : 'default';
      const tip = $('#maptip');
      if (h) {
        tip.style.display = 'block';
        tip.style.left = `${e.clientX - r.left + 14}px`;
        tip.style.top = `${e.clientY - r.top + 10}px`;
        tip.innerHTML = this.hoverText(h);
      } else tip.style.display = 'none';
    });
    mapEl.addEventListener('mouseleave', () => { this.map.hover = null; $('#maptip').style.display = 'none'; });
    mapEl.addEventListener('click', (e) => {
      const r = mapEl.getBoundingClientRect();
      const h = this.map.hit(e.clientX - r.left, e.clientY - r.top);
      if (this.map.lineFrom) {
        if (h?.kind === 'node' && h.id !== this.map.lineFrom) this.confirmNewLine(this.map.lineFrom, h.id);
        else if (!h) this.map.lineFrom = null;
        return;
      }
      this.select(h);
    });
    const stripEl = $('#strip');
    stripEl.addEventListener('mousemove', (e) => {
      const r = stripEl.getBoundingClientRect();
      this.strip.hoverX = e.clientX - r.left;
      const info = this.strip.hoverInfo(e.clientX - r.left);
      if (info) this.showTip(info, e.clientX, e.clientY - 10, true);
      else this.hideTip();
    });
    stripEl.addEventListener('mouseleave', () => { this.strip.hoverX = null; this.hideTip(); });

    document.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el) return;
      e.preventDefault();
      const a = JSON.parse(el.dataset.act!);
      this.ui(a);
    });
    document.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.range) {
        const a = JSON.parse(el.dataset.range);
        if (a.kind === 'setSave') this.act({ kind: 'setSave', unit: a.unit, pref: Number(el.value) });
        if (a.kind === 'coalStock') this.act({ kind: 'coalStock', days: Number(el.value) }, true);
      }
    });
    document.addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.select) {
        const a = JSON.parse(el.dataset.select);
        if (a.kind === 'setMaint') this.act({ kind: 'setMaint', unit: a.unit, season: Number(el.value) });
      }
      if (el.id === 'priceInput') this.act({ kind: 'setPrice', price: Number(el.value) });
    });
    document.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).matches('input[type=range]')) this.dragging = true; });
    document.addEventListener('mouseup', () => { this.dragging = false; });
    document.addEventListener('mouseover', (e) => {
      const el = (e.target as HTMLElement).closest('[data-tip]') as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      this.showTip(this.tipHtml(el.dataset.tip!), r.left, r.bottom + 8, false);
    });
    document.addEventListener('mouseout', (e) => {
      const el = (e.target as HTMLElement).closest('[data-tip]');
      if (el) this.hideTip();
    });
    document.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (!$('#modal').classList.contains('hidden')) return;
      if (e.key === ' ') { e.preventDefault(); this.setSpeed(this.runner.speed === 0 ? 1 : 0); }
      if (e.key === '1') this.setSpeed(1);
      if (e.key === '2') this.setSpeed(2);
      if (e.key === '3' || e.key === '4') this.setSpeed(4);
      if (e.key === 'Escape') { this.map.lineFrom = null; this.select(null); }
    });
  }

  resize() {
    this.map.resize();
    this.strip.resize();
  }

  newGame(seed: number, mode: Mode, tutorial: boolean) {
    const g = Game.create(seed, mode);
    if (!tutorial) g.act({ kind: 'tutorial', skip: true });
    this.attach(g);
    this.tutorialOn = tutorial;
    this.toast(`New ${mode} game, seed ${seed}.`);
  }

  attach(g: Game) {
    this.runner.setGame(g);
    this.runner.autoPause = store.prefs().autoPause;
    this.runner.onSeasonStart = (game) => {
      const ok = store.putSave(toSave(game, 'Autosave'));
      if (!ok) this.toast('Autosave failed: browser storage is full or blocked.', true);
    };
    this.runner.onAutoPause = (n) => { this.bubble = { n, shownAt: performance.now() }; };
    g.onNotice = ((orig) => (n: Notice) => {
      orig?.(n);
      if (n.major || n.kind !== 'info' || !this.bubble || performance.now() - this.bubble.shownAt > 4000) this.bubble = { n, shownAt: performance.now() };
      if (n.kind === 'warn' && n.major) this.sawWarning = true;
      if (this.tutorialOn && !g.state.tutorial.done && TUTORIAL[g.state.tutorial.step]?.until === 'warning' && n.kind === 'warn' && n.major) this.tutorialNext();
    })(g.onNotice);
    this.endShown = !!g.state.ended && !g.state.overtime;
    this.sawWarning = false;
    this.tutorialOn = !g.state.tutorial.done;
    this.map.selected = null;
    this.map.lineFrom = null;
    this.lastPanelHtml = '';
    this.setSpeed(0);
  }

  // ---------------------------------------------------------------- actions
  act(a: Action, quiet = false): boolean {
    const r = this.runner.act(a);
    if (!quiet && r.msg) this.toast(r.msg, !r.ok);
    if (r.ok && this.tutorialOn) {
      const step = TUTORIAL[this.game.state.tutorial.step];
      if (step?.until === 'build' && a.kind === 'build') this.tutorialNext();
      if (step?.until === 'price' && a.kind === 'setPrice') this.tutorialNext();
    }
    this.lastPanelHtml = '';
    return r.ok;
  }

  ui(a: any) {
    switch (a.kind) {
      case 'speed': return this.setSpeed(a.v as Speed);
      case 'tab':
        this.tab = a.tab;
        this.lastPanelHtml = '';
        if (this.tutorialOn && a.tab === 'outlook' && TUTORIAL[this.game.state.tutorial.step]?.until === 'outlook') this.tutorialNext();
        return;
      case 'price': return void this.act({ kind: 'setPrice', price: this.game.state.price + a.d });
      case 'selectLine': return this.select({ kind: 'line', id: a.id });
      case 'lineMode':
        this.map.lineFrom = a.from;
        this.toast('Click another place on the map to build a line to it (Esc to cancel).');
        return;
      case 'repairFirst': {
        const q = [a.line, ...this.game.state.repairQueue.filter((x) => x !== a.line)];
        return void this.act({ kind: 'repairOrder', queue: q });
      }
      case 'menu': return this.menu();
      case 'tutNext': return this.tutorialNext();
      case 'tutSkip':
        this.game.act({ kind: 'tutorial', skip: true });
        this.tutorialOn = false;
        return;
      case 'dismiss': this.bubble = null; return;
      case 'closeModal': return this.closeModal();
      default:
        if (a.confirm && !window.confirm(a.confirm)) return;
        delete a.confirm;
        this.act(a as Action);
    }
  }

  setSpeed(s: Speed) {
    if (this.game.state.ended && !this.game.state.overtime && s > 0) return;
    this.runner.setSpeed(s);
    this.lastTopHtml = '';
  }

  select(sel: Selection) {
    this.map.selected = sel;
    if (sel) this.tab = 'place';
    this.lastPanelHtml = '';
  }

  confirmNewLine(from: string, to: string) {
    const c = newLineCost(this.game, from, to, this.lineMw);
    this.map.lineFrom = null;
    if (!c.ok) return this.toast(`Too far: ${c.km.toFixed(0)} km (range ${P.lineRangeKm} km).`, true);
    this.modal(`<div class="dialog" style="width:460px"><h2>New line: ${nodeDef(from).name} – ${nodeDef(to).name}</h2>
      <p>${c.km.toFixed(0)} km. Choose a capacity:</p>
      <div class="opts">${[100, 150, 250].map((mw) => `<button class="opt" data-act='${JSON.stringify({ kind: 'newLine', a: from, b: to, mw })}'><b>${mw} MW</b><br><span class="muted">${fmtM(newLineCost(this.game, from, to, mw).cost)}</span></button>`).join('')}</div>
      <p style="margin-top:12px"><button class="btn" data-act='{"kind":"closeModal"}'>Cancel</button></p></div>`);
    const once = (e: Event) => {
      if ((e.target as HTMLElement).closest('[data-act]')) { this.closeModal(); document.removeEventListener('click', once, true); }
    };
    setTimeout(() => document.addEventListener('click', once, true), 0);
  }

  tutorialNext() {
    const s = this.game.state;
    const next = s.tutorial.step + 1;
    if (next >= TUTORIAL.length) {
      this.game.act({ kind: 'tutorial', step: next });
      s.tutorial.done = true;
      this.tutorialOn = false;
    } else this.game.act({ kind: 'tutorial', step: next });
    this.lastAdvisorHtml = '';
  }

  // ---------------------------------------------------------------- frame loop
  frame(now: number) {
    const dt = now - this.lastFrame;
    this.lastFrame = now;
    if ($('#modal').classList.contains('hidden') || this.runner.speed === 0) this.runner.advance(dt);
    const g = this.game;
    if (g.state.ended && !g.state.overtime && !this.endShown) {
      this.endShown = true;
      this.endScreen();
    }
    this.map.draw(now);
    this.strip.draw();
    this.renderTop();
    if (!this.dragging) this.renderPanel();
    this.renderAdvisor(now);
    requestAnimationFrame((t) => this.frame(t));
  }

  renderTop() {
    const s = this.game.state;
    const sp = this.runner.speed;
    const debt = Math.max(0, -s.cash);
    const apprCls = s.approval <= 25 ? 'bad' : s.approval <= 45 ? 'warn' : '';
    const cashCls = debt > s.creditLimit ? 'bad' : debt > 0.7 * s.creditLimit ? 'warn' : '';
    const gap = (s.price - s.fair) / s.fair;
    const html = `<div class="brand" title="Lumen Valley"><span class="sunlogo"></span><span class="bname">Lumen Valley</span></div>
      <div class="chip" title="${dateText(s.tick)}"><b>${shortDate(s.tick)}</b><span class="muted hr">${String(s.tick % 24).padStart(2, '0')}:00</span></div>
      <div class="speed">${([0, 1, 2, 4] as Speed[]).map((v) => `<button class="${sp === v ? 'on' : ''}" data-act='{"kind":"speed","v":${v}}' title="${v === 0 ? 'Pause (space)' : v + '× speed'}">${v === 0 ? '❚❚' : v + '×'}</button>`).join('')}</div>
      <div class="chip hoverable ${cashCls}" data-tip="cash">Cash <b>${fmtM(s.cash)}</b></div>
      <div class="chip hoverable ${apprCls}" data-tip="approval">Approval <b>${s.approval.toFixed(0)}</b></div>
      <div class="chip price" data-tip="price">Price <button class="btn small" data-act='{"kind":"price","d":-1}'>−</button><span class="cur">§</span><input id="priceInput" value="${s.price}" title="Retail price, § per MWh"><span class="muted perunit">/MWh</span><button class="btn small" data-act='{"kind":"price","d":1}'>+</button><span class="${Math.abs(gap) > 0.02 ? (gap > 0 ? 'badtxt' : 'good') : 'muted'}">fair §${s.fair.toFixed(0)}</span></div>
      <div class="spacer"></div>
      <div class="chip" title="Score so far">Score <b>${Math.round(s.score)}</b></div>
      <button class="btn" data-act='{"kind":"menu"}'>Menu</button>`;
    if (html !== this.lastTopHtml) {
      const focused = document.activeElement?.id === 'priceInput';
      if (focused) return; // don't clobber typing
      $('#topbar').innerHTML = html;
      this.lastTopHtml = html;
    }
  }

  renderPanel() {
    const g = this.game;
    const tabs: [Tab, string][] = [['outlook', 'Outlook'], ['place', 'Place'], ['money', 'Money & tools'], ['log', 'Log']];
    let body = '';
    try {
      if (this.tab === 'outlook') body = outlookPanel(g);
      else if (this.tab === 'place') body = placePanel(g, this.map.selected);
      else if (this.tab === 'money') body = moneyPanel(g);
      else body = logPanel(g);
    } catch (err) {
      body = `<div class="card badtxt">Panel error: ${escapeHtml(String(err))}</div>`;
      console.error(err);
    }
    const html = `<div class="tabs">${tabs.map(([k, n]) => `<button data-tab="${k}" class="${this.tab === k ? 'on' : ''}" data-act='{"kind":"tab","tab":"${k}"}'>${n}</button>`).join('')}</div><div class="tabbody">${body}</div>`;
    if (html === this.lastPanelHtml) return;
    const panel = $('#panel');
    const scroll = panel.querySelector('.tabbody')?.scrollTop ?? 0;
    panel.innerHTML = html;
    const tb = panel.querySelector('.tabbody');
    if (tb) tb.scrollTop = scroll;
    this.lastPanelHtml = html;
  }

  /** Has the player already done what this tutorial step asks? */
  tutorialMet(until: string): boolean {
    const s = this.game.state;
    if (until === 'build') return Object.keys(s.stats.builtTypes).length > 0;
    if (until === 'price') return s.price !== P.startPrice || this.runner.log.some((l) => l.action.kind === 'setPrice');
    if (until === 'outlook') return this.tab === 'outlook';
    if (until === 'warning') return this.sawWarning || s.notices.some((n) => n.kind === 'warn' && n.major);
    return false;
  }

  renderAdvisor(now: number) {
    const g = this.game;
    const s = g.state;
    let html = '';
    document.querySelectorAll('.hl').forEach((e) => e.classList.remove('hl'));
    if (this.tutorialOn && !s.tutorial.done && TUTORIAL[s.tutorial.step]) {
      // A step whose goal was already reached (the player got ahead of Otto) shouldn't wait for it again.
      if (TUTORIAL[s.tutorial.step].until === 'warning' && this.tutorialMet('warning')) this.tutorialNext();
    }
    if (this.tutorialOn && !s.tutorial.done && TUTORIAL[s.tutorial.step]) {
      const st = TUTORIAL[s.tutorial.step];
      const met = st.until === 'next' || this.tutorialMet(st.until);
      html = `${OTTER_SVG}<div class="bubble"><div class="who"><span>Otto · tutorial ${s.tutorial.step + 1}/${TUTORIAL.length}</span></div>${escapeHtml(st.text)}<div class="actions">${met ? `<button class="btn small primary" data-act='{"kind":"tutNext"}'>${s.tutorial.step === TUTORIAL.length - 1 ? 'Thanks, Otto' : 'Next'}</button>` : `<span class="muted" style="font-size:12px">${{ build: 'Waiting for you to build something…', price: 'Waiting for a price change…', outlook: 'Open the Outlook tab…', warning: 'Run the clock…', next: '' }[st.until]}</span>`}<button class="btn small" data-act='{"kind":"tutSkip"}'>Skip tutorial</button></div></div>`;
      if (st.target) document.querySelector(st.target)?.classList.add('hl');
    } else if (this.bubble) {
      const age = now - this.bubble.shownAt;
      const n = this.bubble.n;
      const life = n.major ? 30000 : 9000;
      if ((age > life && this.runner.speed > 0) || s.tick - n.tick > 48) this.bubble = null;
      else {
        const extra = n.text.startsWith('Blackout') ? `<div class="muted" style="font-size:12px;margin-top:4px">Check the strip below and the town in the Place tab for details.</div>` : '';
        html = `${OTTER_SVG}<div class="bubble ${n.kind}"><div class="who"><span>Otto · ${whenText(n.tick)}</span><a href="#" data-act='{"kind":"dismiss"}'>×</a></div>${escapeHtml(n.text)}${extra}${this.runner.speed === 0 && n.major ? `<div class="actions"><button class="btn small primary" data-act='{"kind":"speed","v":1}'>Carry on</button></div>` : ''}</div>`;
      }
    }
    if (html !== this.lastAdvisorHtml) {
      $('#advisor').innerHTML = html;
      this.lastAdvisorHtml = html;
    }
  }

  // ---------------------------------------------------------------- tooltips
  hoverText(h: NonNullable<Selection>): string {
    const s = this.game.state;
    if (h.kind === 'line') {
      const l = s.lines.find((x) => x.id === h.id)!;
      return `<b>${nodeDef(l.a).name} – ${nodeDef(l.b).name}</b><br>${Math.round(Math.abs(l.flow))} / ${l.mw} MW${l.damaged ? ' · <span class="badtxt">damaged</span>' : ''}`;
    }
    const d = nodeDef(h.id);
    const c = s.consumers.find((x) => x.id === h.id);
    if (c?.active) {
      const short = c.demand - c.served;
      return `<b>${d.name}</b><br>${Math.round(c.demand)} MW demand${short > 0.5 ? `<br><span class="badtxt">${Math.round(short)} MW short: ${escapeHtml(c.cause)}</span>` : ''}`;
    }
    const units = s.units.filter((u) => u.node === h.id && u.status !== 'retired');
    return `<b>${d.name}</b>${units.map((u) => `<br>${PLANTS[u.type].name}: ${u.status === 'building' ? 'building' : Math.round(Math.max(0, u.output)) + ' MW'}`).join('')}${d.plots > units.length ? `<br><span class="muted">${d.plots - units.length} free plot(s)</span>` : ''}`;
  }

  tipHtml(kind: string): string {
    const s = this.game.state;
    if (kind === 'approval') {
      return `<b>Approval ${s.approval.toFixed(1)} / 100</b><br><span class="muted">What moved it, this season and last:</span>${ledgerTable(s.ledger.approval, s.lastLedger.approval, (v) => (v > 0 ? '+' : '') + v.toFixed(1))}<div class="muted" style="margin-top:4px">At or below ${P.fireThreshold} at the end of two seasons in a row, or 0 at any time, and the board replaces you.</div>`;
    }
    if (kind === 'cash') {
      return `<b>Cash ${fmtM(s.cash)}</b><br><span class="muted">Credit limit ${fmtM(s.creditLimit)}</span>${ledgerTable(s.ledger.cash, s.lastLedger.cash, fmtM)}`;
    }
    if (kind === 'price') {
      return `<b>Retail price ${perMWh(s.price, s.price % 1 ? 1 : 0)}</b><br>Customers think <b>${perMWh(s.fair, 1)}</b> is fair. It drifts up slowly and follows fuel costs with a lag.<br>Above fair costs approval every season; below fair earns it back at half the rate. Sudden big rises cost extra.`;
    }
    return '';
  }

  showTip(html: string, x: number, y: number, above: boolean) {
    const t = $('#tooltip');
    t.innerHTML = html;
    t.classList.remove('hidden');
    const r = t.getBoundingClientRect();
    let left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x));
    let top = above ? y - r.height - 6 : y;
    if (top < 4) top = 4;
    t.style.left = `${left}px`;
    t.style.top = `${top}px`;
  }
  hideTip() {
    $('#tooltip').classList.add('hidden');
  }

  toast(msg: string, err = false) {
    const d = document.createElement('div');
    d.textContent = msg;
    if (err) d.className = 'err';
    $('#toast').appendChild(d);
    setTimeout(() => d.remove(), err ? 4500 : 3000);
  }

  // ---------------------------------------------------------------- modals
  modal(html: string) {
    const m = $('#modal');
    m.innerHTML = html;
    m.classList.remove('hidden');
  }
  closeModal() {
    $('#modal').classList.add('hidden');
    $('#modal').innerHTML = '';
  }

  startScreen() {
    this.setSpeed(0);
    let mode: Mode = 'standard';
    let tutorial = true;
    const saves = store.listSaves();
    const seed = Math.floor(Math.random() * 999999) + 1;
    const draw = () => {
      this.modal(`<div class="dialog">
        <div style="display:flex;gap:14px;align-items:center">${OTTER_SVG}<div><h1>Lumen Valley</h1><div class="muted">Run the valley's power co-op for a 16-year charter. Keep the lights on, the books balanced, and folk happy.</div></div></div>
        <h2>Mode</h2><div class="opts">
          ${(['cosy', 'standard', 'stormy'] as Mode[]).map((m) => `<button class="opt ${mode === m ? 'on' : ''}" data-mode="${m}"><b>${m[0].toUpperCase() + m.slice(1)}</b><br><span class="muted" style="font-size:12.5px">${m === 'cosy' ? 'Slower growth, milder events, bigger cushion. For learning.' : m === 'standard' ? 'The valley as designed. Most first runs do not finish.' : 'Faster growth, harsher and earlier events.'}</span></button>`).join('')}
        </div>
        <h2>Seed</h2><div class="row" style="justify-content:flex-start"><input type="text" id="seedIn" value="${seed}" style="width:140px"> <span class="muted" style="font-size:12.5px">Same seed, same weather and events. Share it to compare runs.</span></div>
        <div class="row" style="justify-content:flex-start;margin-top:8px"><label><input type="checkbox" id="tutIn" ${tutorial ? 'checked' : ''}> First year with Otto's tutorial</label></div>
        <div class="row" style="justify-content:flex-start;margin-top:6px"><label><input type="checkbox" id="apIn" ${store.prefs().autoPause ? 'checked' : ''}> Auto-pause on major events</label></div>
        <div style="display:flex;gap:8px;margin-top:16px"><button class="btn primary" id="goBtn" style="font-size:16px;padding:8px 18px">Start the charter</button>
        ${saves.length ? `<button class="btn" id="contBtn">Continue “${escapeHtml(saves[0].name)}”</button>` : ''}
        <button class="btn" id="loadBtn">Load / import…</button></div>
        </div>`);
      document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { mode = (b as HTMLElement).dataset.mode as Mode; tutorial = ($('#tutIn') as HTMLInputElement).checked; draw(); }));
      $('#goBtn').addEventListener('click', () => {
        const sd = parseInt(($('#seedIn') as HTMLInputElement).value.replace(/\D/g, ''), 10) || 1;
        store.setPrefs({ autoPause: ($('#apIn') as HTMLInputElement).checked });
        this.newGame(sd, mode, ($('#tutIn') as HTMLInputElement).checked);
        this.closeModal();
      });
      $('#contBtn')?.addEventListener('click', () => { this.loadSave(saves[0].name); });
      $('#loadBtn').addEventListener('click', () => this.saveDialog(true));
    };
    draw();
  }

  loadSave(name: string) {
    const sv = store.getSave(name);
    if (!sv) return this.toast('Save not found.', true);
    try {
      const g = deserialize(JSON.stringify(sv));
      this.attach(g);
      this.closeModal();
      this.toast(`Loaded “${name}”.`);
    } catch (e) {
      this.toast(String((e as Error).message), true);
    }
  }

  menu() {
    this.setSpeed(0);
    const ap = this.runner.autoPause;
    this.modal(`<div class="dialog" style="width:520px"><h2>Menu</h2>
      <div style="display:flex;flex-direction:column;gap:8px">
      <button class="btn" id="mSave">Save / load / export…</button>
      <button class="btn" id="mAp">Auto-pause on major events: ${ap ? 'on' : 'off'}</button>
      <button class="btn" id="mNew">New game…</button>
      <button class="btn primary" data-act='{"kind":"closeModal"}'>Back to the valley</button></div>
      <h2>How to play</h2><div style="font-size:13px;line-height:1.45">Click places on the map to build plants and lines. Set the price in the top bar. Watch the strip along the bottom and the Outlook tab: keep dependable capacity above the forecast peak, especially for winter evenings. Hover the cash and approval figures to see what moved them. Space pauses; 1, 2, 3 set the speed.</div></div>`);
    $('#mSave').addEventListener('click', () => this.saveDialog(false));
    $('#mAp').addEventListener('click', () => { this.runner.autoPause = !ap; store.setPrefs({ autoPause: !ap }); this.menu(); });
    $('#mNew').addEventListener('click', () => this.startScreen());
  }

  saveDialog(fromStart: boolean) {
    const saves = store.listSaves();
    const g = this.game;
    this.modal(`<div class="dialog" style="width:600px"><h2>Saves</h2>
      ${fromStart ? '' : `<div class="row" style="justify-content:flex-start"><input type="text" id="saveName" value="${escapeHtml(`Year ${Math.floor(g.state.tick / TICKS_PER_YEAR) + 1} ${SEASON_NAMES[Math.floor(g.state.tick / 144) % 4]}`)}" style="width:220px"><button class="btn primary" id="doSave">Save</button><button class="btn" id="doExport">Export current to file</button></div>`}
      <table class="t" style="margin-top:10px"><tr><th>Name</th><th>Game date</th><th>Saved</th><th></th></tr>
      ${saves.map((s) => `<tr><td>${escapeHtml(s.name)}</td><td>${dateText(s.state.tick)}<br><span class="muted">${s.state.mode} · seed ${s.state.seed}</span></td><td class="muted">${new Date(s.savedAt).toLocaleString()}</td><td style="white-space:nowrap"><button class="btn small" data-load="${escapeHtml(s.name)}">Load</button> <button class="btn small" data-exp="${escapeHtml(s.name)}">Export</button> <button class="btn small danger" data-del="${escapeHtml(s.name)}">×</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No saves yet.</td></tr>'}</table>
      <h2>Import</h2><input type="file" id="importFile" accept=".json,application/json">
      <p><button class="btn" id="backBtn">Back</button></p></div>`);
    $('#doSave')?.addEventListener('click', () => {
      const name = ($('#saveName') as HTMLInputElement).value.trim() || 'Save';
      if (store.putSave(toSave(g, name))) this.toast(`Saved “${name}”.`);
      else this.toast('Could not save: browser storage is full or blocked.', true);
      this.saveDialog(fromStart);
    });
    $('#doExport')?.addEventListener('click', () => this.download(serialize(g, 'export'), `lumen-valley-seed${g.state.seed}-y${Math.floor(g.state.tick / TICKS_PER_YEAR) + 1}.json`));
    document.querySelectorAll('[data-load]').forEach((b) => b.addEventListener('click', () => this.loadSave((b as HTMLElement).dataset.load!)));
    document.querySelectorAll('[data-exp]').forEach((b) => b.addEventListener('click', () => {
      const sv = store.getSave((b as HTMLElement).dataset.exp!);
      if (sv) this.download(JSON.stringify(sv), `lumen-valley-${sv.name.replace(/\W+/g, '-')}.json`);
    }));
    document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { store.deleteSave((b as HTMLElement).dataset.del!); this.saveDialog(fromStart); }));
    $('#importFile').addEventListener('change', async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      try {
        const g2 = deserialize(await f.text());
        this.attach(g2);
        this.closeModal();
        this.toast('Save imported.');
      } catch (err) {
        this.toast(`Import failed: ${(err as Error).message}`, true);
      }
    });
    $('#backBtn').addEventListener('click', () => (fromStart ? this.startScreen() : this.menu()));
  }

  download(text: string, name: string) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  endScreen() {
    const g = this.game;
    const s = g.state;
    const end = s.ended!;
    const variant = s.mode;
    const rank = store.addScore(variant, { score: Math.round(s.score), seed: s.seed, outcome: end.reason, year: Math.floor(end.tick / TICKS_PER_YEAR) + 1, date: new Date().toISOString().slice(0, 10) });
    const best = store.scores(variant);
    const years = s.yearScore.map((v) => v ?? 0);
    const maxY = Math.max(1, ...years.map(Math.abs));
    const W = 600, H = 120;
    const bars = years.map((v, i) => {
      const bw = W / Math.max(CHARTER_YEARS, years.length);
      const h = (Math.abs(v) / maxY) * (H - 20);
      return `<rect x="${i * bw + 3}" y="${v >= 0 ? H - 14 - h : H - 14}" width="${bw - 6}" height="${h}" rx="4" fill="${v >= 0 ? '#8fdcbc' : '#ff8a8a'}" stroke="#4a4060" stroke-width="2"/><text x="${i * bw + bw / 2}" y="${H}" font-size="10" text-anchor="middle" fill="#8b819b">${i + 1}</text>`;
    }).join('');
    const mixTotal = Object.values(s.stats.mix).reduce((a, b) => a + b, 0) || 1;
    const mix = SOURCES.filter((x) => (s.stats.mix[x.key] ?? 0) > 0).map((x) => `<div style="width:${(100 * (s.stats.mix[x.key] ?? 0)) / mixTotal}%;background:${x.col};height:22px;border-right:2px solid #fff" title="${x.name} ${((100 * (s.stats.mix[x.key] ?? 0)) / mixTotal).toFixed(0)}%"></div>`).join('');
    const mixLegend = SOURCES.filter((x) => (s.stats.mix[x.key] ?? 0) / mixTotal > 0.01).map((x) => `<span style="white-space:nowrap"><span style="display:inline-block;width:10px;height:10px;background:${x.col};border:1.5px solid #4a4060;border-radius:3px"></span> ${x.name} ${((100 * (s.stats.mix[x.key] ?? 0)) / mixTotal).toFixed(0)}%</span>`).join(' &nbsp;');
    const w = s.stats.worst;
    const title = end.reason === 'charter' ? 'Charter complete!' : end.reason === 'fired' ? 'The board has replaced you' : 'Bankrupt';
    this.modal(`<div class="dialog" style="width:700px"><div style="display:flex;gap:14px;align-items:center">${OTTER_SVG}<div><h1>${title}</h1><div class="muted">${escapeHtml(end.text)}</div></div></div>
      <div class="row" style="margin-top:10px"><div style="font-size:32px;font-weight:800">${Math.round(s.score).toLocaleString()} points</div><div class="muted">${s.mode} · seed <b>${s.seed}</b> · ended ${dateText(end.tick)}</div></div>
      <h2>Year by year</h2><svg viewBox="0 0 ${W} ${H}" width="100%">${bars}</svg>
      <h2>Worst blackout</h2><div>${w ? `${whenText(w.start)}: ${w.end - w.start} hours, ${Math.round(w.mwh)} MWh unserved in ${w.towns.map((id) => nodeDef(id).name).join(', ')}. Cause: ${escapeHtml(w.cause)}.` : 'None. The lights never went out.'}</div>
      <div class="muted" style="font-size:12.5px">Delivered ${(s.stats.delivered / 1000).toFixed(0)} GWh, lost ${(s.stats.unserved / 1000).toFixed(1)} GWh across ${s.stats.blackouts.length} blackouts.</div>
      <h2>Energy mix</h2><div style="display:flex;border:2.5px solid #4a4060;border-radius:10px;overflow:hidden">${mix}</div><div style="font-size:12.5px;margin-top:4px">${mixLegend}</div>
      <h2>Best scores (${variant})</h2><table class="t"><tr><th>#</th><th class="num">Score</th><th>Outcome</th><th>Seed</th><th>Date</th></tr>${best.map((b, i) => `<tr style="${i === rank ? 'background:#fffbe8;font-weight:800' : ''}"><td>${i + 1}</td><td class="num">${b.score.toLocaleString()}</td><td>${b.outcome === 'charter' ? 'completed' : b.outcome} (y${b.year})</td><td>${b.seed}</td><td>${b.date}</td></tr>`).join('')}</table>
      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="btn primary" id="eNew">New game</button>
        <button class="btn" id="eSame">Replay seed ${s.seed}</button>
        ${end.reason === 'charter' ? '<button class="btn" id="eOver">Keep going (overtime)</button>' : ''}
        <button class="btn" id="eLook">Look at the valley</button></div></div>`);
    $('#eNew').addEventListener('click', () => this.startScreen());
    $('#eSame').addEventListener('click', () => { this.newGame(s.seed, s.mode, false); this.closeModal(); });
    $('#eOver')?.addEventListener('click', () => { this.act({ kind: 'continueOvertime' }); this.closeModal(); this.endShown = false; });
    $('#eLook').addEventListener('click', () => this.closeModal());
  }
}

declare global {
  interface Window { lv: App }
}
window.lv = new App();
void MODES; void eventName;
