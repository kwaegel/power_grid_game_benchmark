// Tiny WebAudio synth for soft UI sounds. No audio files.
let ctx = null;
let enabled = true;

export function setSound(on) { enabled = on; }
function ac() {
  if (!enabled) return null;
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}
function note(freq, start, dur, type = 'sine', vol = 0.08) {
  const c = ac(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = freq;
  const t0 = c.currentTime + start;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
export const sfx = {
  click: () => note(660, 0, 0.08, 'triangle', 0.05),
  build: () => { note(523, 0, 0.12, 'triangle'); note(784, 0.09, 0.18, 'triangle'); },
  done: () => { note(659, 0, 0.1); note(880, 0.08, 0.1); note(1047, 0.16, 0.2); },
  error: () => note(220, 0, 0.15, 'square', 0.03),
  alert: () => { note(880, 0, 0.18, 'sine', 0.07); note(698, 0.18, 0.28, 'sine', 0.07); },
  blackout: () => { note(196, 0, 0.3, 'triangle', 0.08); note(147, 0.15, 0.4, 'triangle', 0.08); },
  coins: () => { note(1319, 0, 0.06, 'square', 0.025); note(1568, 0.05, 0.08, 'square', 0.025); },
  gameover: () => { [523, 440, 349, 262].forEach((f, i) => note(f, i * 0.22, 0.35, 'triangle', 0.08)); },
};
