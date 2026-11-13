// Hand-drawn canvas art for buildings, disasters, seasons and weather. Everything is vector code.
const TAU = Math.PI * 2;

export function rrect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function circle(ctx, x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, TAU); ctx.fillStyle = fill; ctx.fill(); }
function ell(ctx, x, y, rx, ry, fill, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU); ctx.fillStyle = fill; ctx.fill(); }

const INK = '#574860';

// Little kawaii face. mood: happy | ok | sad | sleep | dead
export function face(ctx, x, y, u, mood = 'happy', k = 1) {
  const e = 7 * u * k, er = 2.3 * u * k;
  ctx.save();
  ctx.strokeStyle = INK; ctx.fillStyle = INK; ctx.lineWidth = Math.max(1, 1.8 * u * k); ctx.lineCap = 'round';
  if (mood === 'sleep') {
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(x + sx * e, y, er * 1.2, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); }
  } else if (mood === 'dead') {
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(x + sx * e - er, y - er); ctx.lineTo(x + sx * e + er, y + er);
      ctx.moveTo(x + sx * e + er, y - er); ctx.lineTo(x + sx * e - er, y + er); ctx.stroke();
    }
  } else {
    circle(ctx, x - e, y, er, INK); circle(ctx, x + e, y, er, INK);
    circle(ctx, x - e + er * 0.4, y - er * 0.4, er * 0.35, '#fff'); circle(ctx, x + e + er * 0.4, y - er * 0.4, er * 0.35, '#fff');
  }
  ctx.globalAlpha = 0.55;
  ell(ctx, x - e - 3 * u * k, y + 4 * u * k, 3 * u * k, 1.8 * u * k, '#f59ac0');
  ell(ctx, x + e + 3 * u * k, y + 4 * u * k, 3 * u * k, 1.8 * u * k, '#f59ac0');
  ctx.globalAlpha = 1;
  ctx.beginPath();
  if (mood === 'happy') ctx.arc(x, y + 2.5 * u * k, 3.6 * u * k, 0.15 * Math.PI, 0.85 * Math.PI);
  else if (mood === 'ok' || mood === 'sleep') { ctx.moveTo(x - 2.5 * u * k, y + 5 * u * k); ctx.lineTo(x + 2.5 * u * k, y + 5 * u * k); }
  else ctx.arc(x, y + 8 * u * k, 3.6 * u * k, 1.2 * Math.PI, 1.8 * Math.PI);
  ctx.stroke();
  ctx.restore();
}

function puffs(ctx, x, y, u, t, amount, color, rise = 30) {
  if (amount <= 0.02) return;
  for (let i = 0; i < 3; i++) {
    const ph = (t / 1700 + i / 3) % 1;
    ctx.globalAlpha = (1 - ph) * 0.75 * Math.min(1, amount);
    circle(ctx, x + Math.sin(ph * 5 + i) * 3 * u + ph * 9 * u, y - ph * rise * u, (4 + ph * 8) * u * (0.6 + 0.4 * amount), color);
  }
  ctx.globalAlpha = 1;
}

function shadow(ctx, cx, cy, u, w = 34) { ell(ctx, cx, cy + 30 * u, w * u, 7 * u, 'rgba(87,72,96,0.13)'); }

// p: { type, status, level, wp, health, out, cap, charge, energy, angle, progress }
export function drawPlant(ctx, p, cx, cy, size, t = 0) {
  const u = size / 100;
  const st = p.status || 'on';
  const running = st === 'on' && (p.frac ?? 1) > 0.01;
  const frac = p.frac ?? (st === 'on' ? 1 : 0);
  const mood = st === 'broken' ? 'dead' : st === 'off' ? 'sleep' : (p.health ?? 100) < 45 ? 'sad' : running ? 'happy' : 'ok';
  ctx.save();
  if (st === 'building') ctx.globalAlpha = 0.5;
  shadow(ctx, cx, cy, u);
  switch (p.type) {
    case 'coal': {
      rrect(ctx, cx + 8 * u, cy - 36 * u, 16 * u, 44 * u, 5 * u); ctx.fillStyle = '#a8999a'; ctx.fill();
      rrect(ctx, cx + 8 * u, cy - 30 * u, 16 * u, 6 * u, 2 * u); ctx.fillStyle = '#f2a0a0'; ctx.fill();
      rrect(ctx, cx - 32 * u, cy - 8 * u, 58 * u, 38 * u, 12 * u); ctx.fillStyle = '#c9b8b2'; ctx.fill();
      rrect(ctx, cx - 32 * u, cy - 8 * u, 58 * u, 9 * u, 6 * u); ctx.fillStyle = '#b5a29c'; ctx.fill();
      face(ctx, cx - 4 * u, cy + 12 * u, u, mood);
      if (running) puffs(ctx, cx + 16 * u, cy - 40 * u, u, t, frac, '#e9e3e6', 34);
      break;
    }
    case 'gas': {
      rrect(ctx, cx - 4 * u, cy - 28 * u, 8 * u, 14 * u, 3 * u); ctx.fillStyle = '#d99273'; ctx.fill();
      rrect(ctx, cx - 28 * u, cy - 16 * u, 56 * u, 46 * u, 22 * u); ctx.fillStyle = '#f9bc9c'; ctx.fill();
      rrect(ctx, cx - 28 * u, cy + 14 * u, 56 * u, 7 * u, 3 * u); ctx.fillStyle = '#f3a582'; ctx.fill();
      face(ctx, cx, cy + 2 * u, u, mood);
      if (running) {
        const f = (0.6 + 0.4 * frac) * (1 + 0.12 * Math.sin(t / 80));
        ctx.beginPath();
        ctx.moveTo(cx, cy - 50 * u * f - 0 * u);
        ctx.quadraticCurveTo(cx + 10 * u * f, cy - 34 * u, cx, cy - 28 * u);
        ctx.quadraticCurveTo(cx - 10 * u * f, cy - 34 * u, cx, cy - 50 * u * f);
        ctx.fillStyle = '#ffb36b'; ctx.fill();
        ell(ctx, cx, cy - 33 * u, 4 * u, 6 * u * f, '#8fbaff');
      }
      break;
    }
    case 'solar': {
      ctx.strokeStyle = '#8b97b8'; ctx.lineWidth = 3 * u;
      ctx.beginPath(); ctx.moveTo(cx - 20 * u, cy + 14 * u); ctx.lineTo(cx - 20 * u, cy + 28 * u); ctx.moveTo(cx + 8 * u, cy + 14 * u); ctx.lineTo(cx + 8 * u, cy + 28 * u); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 38 * u, cy + 16 * u); ctx.lineTo(cx + 18 * u, cy + 16 * u); ctx.lineTo(cx + 28 * u, cy - 16 * u); ctx.lineTo(cx - 28 * u, cy - 16 * u); ctx.closePath();
      ctx.fillStyle = running ? '#86a9ea' : '#97a6c6'; ctx.fill();
      ctx.lineJoin = 'round'; ctx.lineWidth = 2.5 * u; ctx.strokeStyle = '#6e8bcb'; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 1.4 * u; ctx.beginPath();
      for (let i = 1; i < 4; i++) { const k = i / 4; ctx.moveTo(cx - 38 * u + 56 * u * k, cy + 16 * u); ctx.lineTo(cx - 28 * u + 56 * u * k, cy - 16 * u); }
      ctx.moveTo(cx - 33 * u, cy); ctx.lineTo(cx + 23 * u, cy); ctx.stroke();
      if (running && frac > 0.3) { ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t / 300); circle(ctx, cx - 6 * u, cy - 6 * u, 3 * u, '#fff'); ctx.globalAlpha = 1; }
      // sunflower buddy
      ctx.strokeStyle = '#7cc47f'; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.moveTo(cx + 30 * u, cy + 30 * u); ctx.lineTo(cx + 30 * u, cy + 2 * u); ctx.stroke();
      ell(ctx, cx + 35 * u, cy + 18 * u, 5 * u, 2.5 * u, '#7cc47f', -0.5);
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + t / 4000; ell(ctx, cx + 30 * u + Math.cos(a) * 8 * u, cy - 4 * u + Math.sin(a) * 8 * u, 5 * u, 3 * u, '#ffd36e', a); }
      circle(ctx, cx + 30 * u, cy - 4 * u, 6.5 * u, '#c58d5a');
      face(ctx, cx + 30 * u, cy - 5 * u, u, mood, 0.55);
      break;
    }
    case 'wind': {
      ell(ctx, cx, cy + 28 * u, 22 * u, 8 * u, '#a6dcc8');
      ctx.beginPath(); ctx.moveTo(cx - 5 * u, cy + 28 * u); ctx.lineTo(cx - 2.5 * u, cy - 22 * u); ctx.lineTo(cx + 2.5 * u, cy - 22 * u); ctx.lineTo(cx + 5 * u, cy + 28 * u); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#e2d6e2'; ctx.lineWidth = 1.5 * u; ctx.stroke();
      const a0 = p.angle || 0;
      for (let i = 0; i < 3; i++) {
        const a = a0 + i * TAU / 3;
        ctx.save(); ctx.translate(cx, cy - 22 * u); ctx.rotate(a);
        ell(ctx, 0, -17 * u, 5.5 * u, 17 * u, i === 0 ? '#ffffff' : '#fdfbff');
        ctx.strokeStyle = '#e0d2e4'; ctx.lineWidth = 1.3 * u; ctx.stroke();
        ell(ctx, 0, -26 * u, 3.5 * u, 5 * u, '#9fe0c9');
        ctx.restore();
      }
      circle(ctx, cx, cy - 22 * u, 9 * u, '#9fe0c9');
      face(ctx, cx, cy - 23 * u, u, mood, 0.55);
      break;
    }
    case 'hydro': {
      rrect(ctx, cx - 36 * u, cy - 30 * u, 72 * u, 26 * u, 10 * u); ctx.fillStyle = '#8fcdee'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2 * u; ctx.beginPath();
      for (let i = 0; i < 2; i++) { const yy = cy - 22 * u + i * 9 * u; for (let x = -30; x <= 22; x += 12) { ctx.moveTo(cx + x * u, yy); ctx.quadraticCurveTo(cx + (x + 3) * u, yy - 3 * u, cx + (x + 6) * u, yy); } }
      ctx.stroke();
      rrect(ctx, cx - 38 * u, cy - 8 * u, 76 * u, 28 * u, 9 * u); ctx.fillStyle = '#ddd6ea'; ctx.fill();
      ctx.strokeStyle = '#c6bdd8'; ctx.lineWidth = 1.5 * u; ctx.beginPath();
      for (let x = -24; x <= 24; x += 16) { ctx.moveTo(cx + x * u, cy - 8 * u); ctx.lineTo(cx + x * u, cy + 20 * u); } ctx.stroke();
      // water wheel
      const a0 = p.angle || 0;
      ctx.save(); ctx.translate(cx + 24 * u, cy + 18 * u);
      circle(ctx, 0, 0, 12 * u, '#c99a6d');
      ctx.rotate(a0); ctx.strokeStyle = '#f3dcc0'; ctx.lineWidth = 2.5 * u; ctx.beginPath();
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; ctx.moveTo(Math.cos(a) * -11 * u, Math.sin(a) * -11 * u); ctx.lineTo(Math.cos(a) * 11 * u, Math.sin(a) * 11 * u); }
      ctx.stroke(); ctx.restore();
      circle(ctx, cx + 24 * u, cy + 18 * u, 3.5 * u, '#f3dcc0');
      if (running) { ctx.strokeStyle = '#bfe6f8'; ctx.lineWidth = 2.5 * u; ctx.beginPath(); const ph = (t / 400) % 1; for (let i = 0; i < 3; i++) { const yy = cy + 22 * u + ((ph + i / 3) % 1) * 10 * u; ctx.moveTo(cx - 26 * u, yy); ctx.lineTo(cx - 4 * u, yy); } ctx.stroke(); }
      face(ctx, cx - 12 * u, cy + 5 * u, u, mood, 0.9);
      break;
    }
    case 'battery': {
      rrect(ctx, cx - 9 * u, cy - 34 * u, 18 * u, 8 * u, 3 * u); ctx.fillStyle = '#e88bb0'; ctx.fill();
      rrect(ctx, cx - 24 * u, cy - 28 * u, 48 * u, 58 * u, 12 * u); ctx.fillStyle = '#fcd0e1'; ctx.fill();
      ctx.lineWidth = 3 * u; ctx.strokeStyle = '#f59ac0'; ctx.stroke();
      const ch = Math.max(0, Math.min(1, p.chargeFrac ?? 0.5));
      if (ch > 0.01) { rrect(ctx, cx - 18 * u, cy + 24 * u - 46 * u * ch, 36 * u, 46 * u * ch, 7 * u); ctx.fillStyle = '#a7e3b0'; ctx.fill(); }
      face(ctx, cx, cy - 6 * u, u, mood, 0.9);
      if ((p.out || 0) < -0.1) { ctx.fillStyle = '#5fb56d'; ctx.font = `900 ${12 * u}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('+', cx + 15 * u, cy - 14 * u); }
      break;
    }
    case 'nuclear': {
      ctx.beginPath();
      ctx.moveTo(cx + 2 * u, cy + 30 * u);
      ctx.quadraticCurveTo(cx + 12 * u, cy, cx + 6 * u, cy - 30 * u);
      ctx.lineTo(cx + 34 * u, cy - 30 * u);
      ctx.quadraticCurveTo(cx + 28 * u, cy, cx + 38 * u, cy + 30 * u);
      ctx.closePath(); ctx.fillStyle = '#ece4f5'; ctx.fill(); ctx.strokeStyle = '#d6c8e6'; ctx.lineWidth = 2 * u; ctx.stroke();
      rrect(ctx, cx + 8 * u, cy - 22 * u, 24 * u, 5 * u, 2 * u); ctx.fillStyle = '#c7a6e8'; ctx.fill();
      ctx.beginPath(); ctx.arc(cx - 12 * u, cy + 30 * u, 24 * u, Math.PI, 0); ctx.closePath(); ctx.fillStyle = '#cbaeea'; ctx.fill();
      circle(ctx, cx - 12 * u, cy + 6 * u, 3 * u, '#e9dcf7');
      face(ctx, cx - 12 * u, cy + 17 * u, u, mood, 0.9);
      if (running) puffs(ctx, cx + 20 * u, cy - 34 * u, u, t, 1, '#ffffff', 30);
      break;
    }
    default: break;
  }
  ctx.restore();
  // status decorations (full opacity)
  if (st === 'building') {
    ctx.save(); ctx.setLineDash([5 * u, 4 * u]); ctx.lineWidth = 2.5 * u; ctx.strokeStyle = '#d9a650';
    rrect(ctx, cx - 40 * u, cy - 40 * u, 80 * u, 76 * u, 14 * u); ctx.stroke(); ctx.restore();
    ring(ctx, cx + 30 * u, cy - 30 * u, 10 * u, p.progress || 0, '#f4b740');
  } else if (st === 'repairing') {
    ring(ctx, cx + 30 * u, cy - 30 * u, 10 * u, p.progress || 0, '#8fd3c7');
    wrench(ctx, cx + 30 * u, cy - 30 * u, u);
  } else if (st === 'broken') {
    ctx.save(); ctx.translate(cx + 24 * u, cy - 24 * u); ctx.rotate(0.6);
    rrect(ctx, -14 * u, -5 * u, 28 * u, 10 * u, 4 * u); ctx.fillStyle = '#fff3e6'; ctx.fill(); ctx.strokeStyle = '#f2b6a0'; ctx.lineWidth = 1.5 * u; ctx.stroke();
    ctx.rotate(-1.2); rrect(ctx, -14 * u, -5 * u, 28 * u, 10 * u, 4 * u); ctx.fillStyle = '#fff3e6'; ctx.fill(); ctx.stroke();
    ctx.restore();
    puffs(ctx, cx - 10 * u, cy - 20 * u, u, t, 0.8, '#9c8f96', 26);
  } else if (st === 'off') {
    ctx.save(); ctx.fillStyle = '#9b8ca3'; ctx.font = `900 ${13 * u}px sans-serif`;
    const b = (t / 900) % 1; ctx.globalAlpha = 1 - b; ctx.fillText('z', cx + 22 * u + b * 6 * u, cy - 22 * u - b * 12 * u);
    ctx.font = `900 ${9 * u}px sans-serif`; ctx.globalAlpha = 1; ctx.fillText('z', cx + 30 * u, cy - 36 * u); ctx.restore();
  }
  if ((p.level || 1) > 1) for (let i = 0; i < p.level - 1; i++) star(ctx, cx - 36 * u + i * 13 * u, cy - 36 * u, 6 * u);
  if (p.wp) umbrella(ctx, cx - 36 * u + ((p.level || 1) - 1) * 13 * u, cy - 36 * u, u);
  if (st !== 'building' && (p.health ?? 100) < 70) {
    const h = Math.max(0, p.health) / 100;
    rrect(ctx, cx - 22 * u, cy + 38 * u, 44 * u, 6 * u, 3 * u); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
    rrect(ctx, cx - 22 * u, cy + 38 * u, 44 * u * h, 6 * u, 3 * u); ctx.fillStyle = h < 0.35 ? '#ec7c7c' : '#f2c14e'; ctx.fill();
  }
}

function ring(ctx, x, y, r, f, color) {
  circle(ctx, x, y, r * 1.15, 'rgba(255,255,255,0.95)');
  ctx.beginPath(); ctx.arc(x, y, r * 0.75, 0, TAU); ctx.strokeStyle = '#efe6e0'; ctx.lineWidth = r * 0.4; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.75, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0.02, f)); ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.stroke(); ctx.lineCap = 'butt';
}
function wrench(ctx, x, y, u) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(-0.8); ctx.fillStyle = '#7d7088';
  rrect(ctx, -1.5 * u, -2 * u, 3 * u, 9 * u, 1.5 * u); ctx.fill(); circle(ctx, 0, -3 * u, 3.5 * u, '#7d7088'); circle(ctx, 0, -4.5 * u, 1.6 * u, '#fff'); ctx.restore();
}
export function star(ctx, x, y, r, fill = '#ffcf55') {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const rr2 = i % 2 ? r * 0.5 : r; ctx.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = '#e8a92a'; ctx.lineWidth = r * 0.18; ctx.lineJoin = 'round'; ctx.stroke();
}
function umbrella(ctx, x, y, u) {
  ctx.beginPath(); ctx.arc(x, y + 2 * u, 7 * u, Math.PI, 0); ctx.closePath(); ctx.fillStyle = '#7ec4e8'; ctx.fill();
  ctx.strokeStyle = '#5a8fb0'; ctx.lineWidth = 1.5 * u; ctx.beginPath(); ctx.moveTo(x, y + 2 * u); ctx.lineTo(x, y + 9 * u); ctx.arc(x - 1.5 * u, y + 9 * u, 1.5 * u, 0, Math.PI); ctx.stroke();
}

// ---------- towns ----------
const ROOFS = ['#f59ac0', '#9fd8f0', '#c7a6e8', '#ffc98a', '#9fe0c9', '#f7a7a7'];
const HOUSE_POS = [[0, 4], [-15, -8], [15, -8], [-17, 14], [17, 14], [0, -20]];
export function drawTown(ctx, town, cx, cy, size, { lit, dark }) {
  const u = size / 78;
  const n = Math.max(1, Math.min(6, Math.round(town.size + 0.2)));
  const big = town.size > 6.5;
  const order = HOUSE_POS.slice(0, n).map((p, i) => [...p, i]).sort((a, b) => a[1] - b[1]);
  for (const [hx, hy, i] of order) {
    const x = cx + hx * u, y = cy + hy * u;
    const w = (big && i === 0 ? 24 : 18) * u, h = (big && i === 0 ? 22 : 15) * u;
    ell(ctx, x, y + h * 0.55, w * 0.65, 3 * u, 'rgba(87,72,96,0.12)');
    rrect(ctx, x - w / 2, y - h / 2, w, h, 4 * u); ctx.fillStyle = '#fff6ea'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - w / 2 - 3 * u, y - h / 2 + 2 * u); ctx.lineTo(x, y - h / 2 - 10 * u); ctx.lineTo(x + w / 2 + 3 * u, y - h / 2 + 2 * u); ctx.closePath();
    ctx.fillStyle = ROOFS[(town.id + i) % ROOFS.length]; ctx.lineJoin = 'round'; ctx.lineWidth = 4 * u; ctx.strokeStyle = ctx.fillStyle; ctx.stroke(); ctx.fill();
    const win = dark ? '#6b6275' : lit ? '#ffe27a' : '#b9d7ee';
    if (lit && !dark) { ctx.globalAlpha = 0.35; circle(ctx, x, y + 1 * u, 8 * u, '#fff2a8'); ctx.globalAlpha = 1; }
    rrect(ctx, x - 3.5 * u, y - 2.5 * u, 7 * u, 6 * u, 2 * u); ctx.fillStyle = win; ctx.fill();
  }
  if (big) star(ctx, cx + 30 * u, cy - 30 * u, 5 * u, '#fff1b8');
}

// ---------- event / season / weather icons ----------
export function drawEventIcon(ctx, type, cx, cy, s, t = 0) {
  const u = s / 100;
  ctx.save();
  switch (type) {
    case 'heatwave': {
      for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + t / 3000; ell(ctx, cx + Math.cos(a) * 34 * u, cy + Math.sin(a) * 34 * u, 9 * u, 4 * u, '#ffb36b', a); }
      circle(ctx, cx, cy, 27 * u, '#ff9f6b'); circle(ctx, cx, cy, 22 * u, '#ffc36b');
      face(ctx, cx, cy, u * 1.4, 'ok');
      ell(ctx, cx + 16 * u, cy - 10 * u, 3.5 * u, 6 * u, '#8fd0f5');
      break;
    }
    case 'coldsnap': {
      ctx.strokeStyle = '#7ec4e8'; ctx.lineWidth = 7 * u; ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3; ctx.beginPath();
        ctx.moveTo(cx - Math.cos(a) * 36 * u, cy - Math.sin(a) * 36 * u); ctx.lineTo(cx + Math.cos(a) * 36 * u, cy + Math.sin(a) * 36 * u); ctx.stroke();
      }
      circle(ctx, cx, cy, 16 * u, '#d9f0fb'); face(ctx, cx, cy, u * 0.9, 'sad');
      break;
    }
    case 'storm': {
      cloud(ctx, cx, cy - 6 * u, u * 1.1, '#a9a3b8');
      ctx.beginPath(); ctx.moveTo(cx + 2 * u, cy + 4 * u); ctx.lineTo(cx - 10 * u, cy + 26 * u); ctx.lineTo(cx, cy + 24 * u); ctx.lineTo(cx - 6 * u, cy + 44 * u); ctx.lineTo(cx + 12 * u, cy + 16 * u); ctx.lineTo(cx + 2 * u, cy + 18 * u); ctx.lineTo(cx + 10 * u, cy + 4 * u); ctx.closePath();
      ctx.fillStyle = '#ffd36e'; ctx.fill();
      face(ctx, cx, cy - 8 * u, u, 'sad');
      break;
    }
    case 'flood': {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); const yy = cy - 18 * u + i * 18 * u; ctx.moveTo(cx - 40 * u, yy);
        for (let x = -40; x < 40; x += 20) ctx.quadraticCurveTo(cx + (x + 5) * u, yy - 10 * u, cx + (x + 10) * u, yy), ctx.quadraticCurveTo(cx + (x + 15) * u, yy + 10 * u, cx + (x + 20) * u, yy);
        ctx.strokeStyle = ['#7ec4e8', '#8fd0f5', '#a8dcf7'][i]; ctx.lineWidth = 8 * u; ctx.lineCap = 'round'; ctx.stroke();
      }
      break;
    }
    case 'drought': {
      circle(ctx, cx, cy, 36 * u, '#ecd3a5');
      ctx.strokeStyle = '#c9a46a'; ctx.lineWidth = 3 * u; ctx.beginPath();
      ctx.moveTo(cx - 20 * u, cy - 20 * u); ctx.lineTo(cx - 4 * u, cy - 4 * u); ctx.lineTo(cx - 10 * u, cy + 14 * u); ctx.moveTo(cx - 4 * u, cy - 4 * u); ctx.lineTo(cx + 18 * u, cy + 2 * u); ctx.lineTo(cx + 24 * u, cy + 20 * u); ctx.moveTo(cx + 18 * u, cy + 2 * u); ctx.lineTo(cx + 22 * u, cy - 18 * u); ctx.stroke();
      ell(ctx, cx + 28 * u, cy - 28 * u, 8 * u, 11 * u, '#8fd0f5');
      ctx.strokeStyle = '#ec7c7c'; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.moveTo(cx + 18 * u, cy - 38 * u); ctx.lineTo(cx + 38 * u, cy - 18 * u); ctx.stroke();
      break;
    }
    case 'wildfire': {
      flame(ctx, cx, cy + 34 * u, 38 * u, t, '#ff8f6b');
      flame(ctx, cx, cy + 34 * u, 24 * u, t + 200, '#ffd36e');
      break;
    }
    case 'quake': {
      rrect(ctx, cx - 40 * u, cy - 6 * u, 80 * u, 34 * u, 10 * u); ctx.fillStyle = '#d9c3a7'; ctx.fill();
      ctx.strokeStyle = '#8f7558'; ctx.lineWidth = 4 * u; ctx.lineJoin = 'round'; ctx.beginPath();
      ctx.moveTo(cx - 6 * u, cy - 6 * u); ctx.lineTo(cx + 4 * u, cy + 6 * u); ctx.lineTo(cx - 6 * u, cy + 14 * u); ctx.lineTo(cx + 6 * u, cy + 28 * u); ctx.stroke();
      ctx.strokeStyle = '#c7a6e8'; ctx.lineWidth = 3 * u; ctx.beginPath();
      for (let i = 0; i < 3; i++) { ctx.moveTo(cx - 30 * u + i * 6 * u, cy - 30 * u + i * 6 * u); ctx.arc(cx - 20 * u, cy - 20 * u, 10 * u + i * 6 * u, Math.PI * 1.1, Math.PI * 1.4); }
      ctx.stroke();
      break;
    }
    case 'gasshock': {
      flame(ctx, cx - 6 * u, cy + 34 * u, 30 * u, t, '#ffb36b');
      ell(ctx, cx - 6 * u, cy + 14 * u, 8 * u, 12 * u, '#8fbaff');
      ctx.fillStyle = '#ec7c7c'; ctx.beginPath(); ctx.moveTo(cx + 30 * u, cy - 34 * u); ctx.lineTo(cx + 44 * u, cy - 14 * u); ctx.lineTo(cx + 35 * u, cy - 14 * u); ctx.lineTo(cx + 35 * u, cy + 10 * u); ctx.lineTo(cx + 25 * u, cy + 10 * u); ctx.lineTo(cx + 25 * u, cy - 14 * u); ctx.lineTo(cx + 16 * u, cy - 14 * u); ctx.closePath(); ctx.fill();
      break;
    }
    default: break;
  }
  ctx.restore();
}
export function cloud(ctx, cx, cy, u, fill) {
  circle(ctx, cx - 18 * u, cy + 4 * u, 14 * u, fill); circle(ctx, cx + 2 * u, cy - 6 * u, 19 * u, fill); circle(ctx, cx + 20 * u, cy + 4 * u, 14 * u, fill);
  rrect(ctx, cx - 32 * u, cy + 2 * u, 66 * u, 16 * u, 8 * u); ctx.fillStyle = fill; ctx.fill();
}
export function flame(ctx, cx, by, h, t, fill) {
  const f = 1 + 0.06 * Math.sin(t / 90);
  ctx.beginPath(); ctx.moveTo(cx, by - h * 1.9 * f);
  ctx.bezierCurveTo(cx + h * 0.9, by - h, cx + h * 0.8, by, cx, by);
  ctx.bezierCurveTo(cx - h * 0.8, by, cx - h * 0.9, by - h, cx, by - h * 1.9 * f);
  ctx.fillStyle = fill; ctx.fill();
}

export function drawSeasonIcon(ctx, season, cx, cy, s) {
  const u = s / 100;
  if (season === 0) { for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; circle(ctx, cx + Math.cos(a) * 22 * u, cy + Math.sin(a) * 22 * u, 17 * u, '#f9b4cf'); } circle(ctx, cx, cy, 14 * u, '#ffd36e'); }
  else if (season === 1) { for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; ell(ctx, cx + Math.cos(a) * 34 * u, cy + Math.sin(a) * 34 * u, 9 * u, 5 * u, '#ffc36b', a); } circle(ctx, cx, cy, 25 * u, '#ffd36e'); }
  else if (season === 2) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.7); ell(ctx, 0, 0, 24 * u, 38 * u, '#f6a77f'); ctx.strokeStyle = '#d9845d'; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.moveTo(0, -30 * u); ctx.lineTo(0, 44 * u); ctx.stroke(); ctx.restore(); }
  else { ctx.strokeStyle = '#8fc7ea'; ctx.lineWidth = 9 * u; ctx.lineCap = 'round'; for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; ctx.beginPath(); ctx.moveTo(cx - Math.cos(a) * 38 * u, cy - Math.sin(a) * 38 * u); ctx.lineTo(cx + Math.cos(a) * 38 * u, cy + Math.sin(a) * 38 * u); ctx.stroke(); } circle(ctx, cx, cy, 10 * u, '#d9f0fb'); }
}

export function drawWeatherIcon(ctx, cloudiness, wind, night, s) {
  const u = s / 100;
  ctx.clearRect(0, 0, s * 2, s);
  if (night) { circle(ctx, 40 * u, 46 * u, 26 * u, '#f3e9b0'); circle(ctx, 52 * u, 38 * u, 22 * u, '#ffffff'); }
  else { circle(ctx, 44 * u, 44 * u, 24 * u, '#ffd36e'); }
  if (cloudiness > 0.25) cloud(ctx, 56 * u, 58 * u, u * (0.55 + cloudiness * 0.5), cloudiness > 0.65 ? '#c5bfd0' : '#eef0f7');
  // wind streaks
  ctx.strokeStyle = '#8fd3c7'; ctx.lineCap = 'round'; ctx.lineWidth = 7 * u;
  const n = wind > 0.9 ? 3 : wind > 0.5 ? 2 : wind > 0.2 ? 1 : 0;
  for (let i = 0; i < n; i++) { const y = (28 + i * 24) * u; ctx.beginPath(); ctx.moveTo(110 * u, y); ctx.lineTo(160 * u, y); ctx.arc(160 * u, y - 9 * u, 9 * u, Math.PI / 2, -Math.PI / 2 * 0.2, true); ctx.stroke(); }
}
