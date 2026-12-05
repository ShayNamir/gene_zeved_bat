"use client";

let ctx: AudioContext | null = null;
let enabled = false;

export function setSoundEnabled(on: boolean) {
  enabled = on;
  if (on && !ctx) ctx = new AudioContext();
  ctx?.resume().catch(() => {});
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "sine", gain = 0.15) {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

export const sfx = {
  tick: () => tone(1200, 0, 0.08, "square", 0.05),
  start: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.09, 0.25, "triangle")),
  reveal: () => {
    tone(392, 0, 0.6, "triangle", 0.2);
    tone(523, 0.12, 0.8, "triangle", 0.2);
  },
  join: () => tone(880, 0, 0.12, "sine", 0.08),
  fanfare: () =>
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.16, i === 5 ? 1.2 : 0.3, "triangle", 0.18)),
};
