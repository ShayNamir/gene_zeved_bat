"use client";

// Everything here is synthesized with Web Audio at runtime: no audio files, no licensing.

type Track = "lobby" | "tension" | "victory";

let ctx: AudioContext | null = null;
let musicBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let sfxOn = true;
let musicOn = true;

const MUSIC_VOL = 0.32;
const SFX_VOL = 0.8;

function ensure(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    musicBus = ctx.createGain();
    musicBus.gain.value = musicOn ? MUSIC_VOL : 0;
    musicBus.connect(comp);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = SFX_VOL;
    sfxBus.connect(comp);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return ctx;
}

/** Browsers block audio until a user gesture; call this from any host click/keypress. */
export function unlockAudio() {
  const c = ensure();
  if (c && c.state !== "running") c.resume().catch(() => {});
  if (c && wanted && !current) startTrack(wanted);
}

export function isAudioUnlocked() {
  return !!ctx && ctx.state === "running";
}

export function setSfxEnabled(on: boolean) {
  sfxOn = on;
}

export function setMusicEnabled(on: boolean) {
  musicOn = on;
  const c = ensure();
  if (c && musicBus) musicBus.gain.setTargetAtTime(on ? MUSIC_VOL : 0, c.currentTime, 0.15);
  if (!on) stopTrack();
  else if (wanted && !current) startTrack(wanted);
}

// ---------- instruments ----------

function tone(
  dest: AudioNode,
  freq: number,
  t: number,
  dur: number,
  type: OscillatorType = "sine",
  gain = 0.2,
  attack = 0.01,
) {
  const c = ctx!;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function noise(dest: AudioNode, t: number, dur: number, gain: number, filter: BiquadFilterType, freq: number, q = 1) {
  const c = ctx!;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, t);
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.05);
  return f;
}

function kick(dest: AudioNode, t: number, gain = 0.7) {
  const c = ctx!;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.frequency.setValueAtTime(150, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
  osc.connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + 0.3);
}

const hat = (dest: AudioNode, t: number, gain = 0.08) => noise(dest, t, 0.04, gain, "highpass", 7000);
const snare = (dest: AudioNode, t: number, gain = 0.25) => {
  noise(dest, t, 0.13, gain, "bandpass", 1800, 0.8);
  tone(dest, 190, t, 0.08, "triangle", gain * 0.5);
};

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// ---------- music sequencer ----------

interface TrackDef {
  bpm: number;
  bars: number;
  step: (dest: AudioNode, s: number, t: number, stepDur: number) => void;
}

// C – Am – F – G, bright and bouncy.
const LOBBY_CHORDS = [
  [60, 64, 67],
  [57, 60, 64],
  [53, 57, 60],
  [55, 59, 62],
];
const LOBBY_MELODY = [76, -1, 79, 76, 74, -1, 72, 74, 76, -1, 72, -1, 69, -1, 67, -1];

const TRACKS: Record<Track, TrackDef> = {
  lobby: {
    bpm: 118,
    bars: 4,
    step(dest, s, t, sd) {
      const bar = Math.floor(s / 16) % 4;
      const i = s % 16;
      const chord = LOBBY_CHORDS[bar];
      if (i % 4 === 0) kick(dest, t, 0.5);
      if (i === 4 || i === 12) snare(dest, t, 0.14);
      if (i % 2 === 1) hat(dest, t, 0.05);
      if (i % 4 === 0 || i === 6 || i === 14) tone(dest, midi(chord[0] - 24), t, sd * 1.8, "triangle", 0.28);
      if (i === 2 || i === 6 || i === 10 || i === 14)
        chord.forEach((n) => tone(dest, midi(n), t, sd * 1.2, "square", 0.025));
      const m = LOBBY_MELODY[(i + bar * 4) % 16];
      if (bar % 2 === 1 && m > 0) tone(dest, midi(m), t, sd * 1.6, "triangle", 0.09);
    },
  },
  tension: {
    bpm: 112,
    bars: 2,
    step(dest, s, t, sd) {
      const i = s % 16;
      const bar = Math.floor(s / 16) % 2;
      const root = bar === 0 ? 45 : 44; // A, then G# for a creeping feel
      if (i % 2 === 0) tone(dest, midi(root - 12), t, sd * 1.4, "sawtooth", 0.1);
      if (i % 4 === 0) kick(dest, t, 0.4);
      hat(dest, t, i % 4 === 2 ? 0.07 : 0.035);
      const arp = [57, 60, 64, 68][(i >> 1) % 4];
      if (i % 2 === 1) tone(dest, midi(arp + 12), t, sd * 0.9, "square", 0.03);
      if (i === 15) tone(dest, midi(81), t, sd, "sine", 0.05);
    },
  },
  victory: {
    bpm: 132,
    bars: 4,
    step(dest, s, t, sd) {
      const bar = Math.floor(s / 16) % 4;
      const i = s % 16;
      const prog = [
        [60, 64, 67],
        [65, 69, 72],
        [67, 71, 74],
        [60, 64, 67],
      ][bar];
      if (i % 4 === 0) kick(dest, t, 0.5);
      if (i === 4 || i === 12) snare(dest, t, 0.18);
      if (i % 2 === 1) hat(dest, t, 0.05);
      if (i % 2 === 0) tone(dest, midi(prog[0] - 24), t, sd * 1.5, "triangle", 0.25);
      const fan = [
        [72, -1, 72, 72, 79, -1, -1, -1, 76, -1, 79, -1, 84, -1, -1, -1],
        [77, -1, 77, 77, 81, -1, -1, -1, 84, -1, 81, -1, 77, -1, -1, -1],
        [79, -1, 79, 79, 83, -1, -1, -1, 86, -1, 83, -1, 79, -1, -1, -1],
        [84, -1, 79, -1, 76, -1, 79, -1, 84, -1, -1, -1, -1, -1, -1, -1],
      ][bar][i];
      if (fan > 0) {
        tone(dest, midi(fan), t, sd * 2.2, "sawtooth", 0.05);
        tone(dest, midi(fan), t, sd * 2.2, "triangle", 0.1);
      }
      if (i === 0) prog.forEach((n) => tone(dest, midi(n), t, sd * 14, "triangle", 0.035, 0.05));
    },
  },
};

let current: Track | null = null;
let wanted: Track | null = null;
let trackGain: GainNode | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let stepIdx = 0;
let nextTime = 0;
let tempoMul = 1;

function startTrack(name: Track) {
  const c = ensure();
  if (!c || c.state !== "running" || !musicBus || !musicOn) return;
  stopTrack();
  current = name;
  trackGain = c.createGain();
  trackGain.gain.setValueAtTime(0.0001, c.currentTime);
  trackGain.gain.exponentialRampToValueAtTime(1, c.currentTime + 0.4);
  trackGain.connect(musicBus);
  stepIdx = 0;
  nextTime = c.currentTime + 0.05;
  const def = TRACKS[name];
  const dest = trackGain;
  timer = setInterval(() => {
    const sd = 60 / (def.bpm * tempoMul) / 4;
    while (nextTime < c.currentTime + 0.12) {
      def.step(dest, stepIdx % (def.bars * 16), nextTime, sd);
      nextTime += sd;
      stepIdx++;
    }
  }, 25);
}

function stopTrack() {
  if (timer) clearInterval(timer);
  timer = null;
  if (trackGain && ctx) {
    const g = trackGain;
    g.gain.cancelScheduledValues(ctx.currentTime);
    g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
    setTimeout(() => g.disconnect(), 800);
  }
  trackGain = null;
  current = null;
}

/** Selects the background loop (or silence). Starts once audio is unlocked. */
export function playMusic(name: Track | null) {
  wanted = name;
  if (name === current) return;
  if (!name) return stopTrack();
  tempoMul = 1;
  startTrack(name);
}

/** 1 = normal speed; the tension loop speeds up toward the end of a question. */
export function setMusicTempo(mul: number) {
  tempoMul = mul;
}

// ---------- effects ----------

function fx(play: (dest: AudioNode, t: number) => void) {
  const c = ensure();
  if (!c || !sfxOn || !sfxBus || c.state !== "running") return;
  play(sfxBus, c.currentTime + 0.01);
}

export const sfx = {
  pop: () =>
    fx((d, t) => {
      const c = ctx!;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.frequency.setValueAtTime(500, t);
      osc.frequency.exponentialRampToValueAtTime(1400, t + 0.07);
      g.gain.setValueAtTime(0.3, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(g).connect(d);
      osc.start(t);
      osc.stop(t + 0.15);
    }),
  tick: (urgent = false) =>
    fx((d, t) => {
      tone(d, urgent ? 1760 : 1320, t, 0.06, "square", 0.08, 0.002);
      noise(d, t, 0.02, 0.1, "highpass", 5000);
    }),
  start: () => fx((d, t) => [523, 659, 784, 1047].forEach((f, i) => tone(d, f, t + i * 0.07, 0.25, "triangle", 0.16))),
  gong: () =>
    fx((d, t) => {
      [110, 163, 221, 296, 370, 523].forEach((f, i) => tone(d, f, t, 3.2 - i * 0.35, "sine", 0.22 / (i + 1), 0.005));
      noise(d, t, 0.6, 0.12, "bandpass", 900, 0.6);
    }),
  drumroll: (dur = 1.3) =>
    fx((d, t) => {
      const hits = Math.floor(dur / 0.045);
      for (let i = 0; i < hits; i++) {
        const k = i / hits;
        noise(d, t + i * 0.045, 0.06, 0.06 + 0.22 * k, "bandpass", 1600 + 600 * k, 0.9);
      }
      noise(d, t + dur, 1.4, 0.35, "highpass", 4500); // crash
      kick(d, t + dur, 0.8);
    }),
  applause: (dur = 4) =>
    fx((d, t) => {
      const claps = Math.floor(dur * 70);
      for (let i = 0; i < claps; i++) {
        const at = Math.random() * dur;
        const env = Math.min(1, at / 0.6) * Math.min(1, (dur - at) / 1.2);
        noise(d, t + at, 0.03 + Math.random() * 0.03, 0.04 + 0.12 * env * Math.random(), "bandpass", 900 + Math.random() * 2600, 1.2);
      }
    }),
  fireworks: (count = 4) =>
    fx((d, t) => {
      for (let n = 0; n < count; n++) {
        const at = t + n * 0.9 + Math.random() * 0.3;
        const f = noise(d, at, 0.7, 0.08, "bandpass", 400, 4);
        f.frequency.exponentialRampToValueAtTime(3500, at + 0.65);
        noise(d, at + 0.7, 0.6, 0.45, "lowpass", 900);
        kick(d, at + 0.7, 0.6);
        for (let k = 0; k < 18; k++) noise(d, at + 0.8 + Math.random() * 0.9, 0.015, 0.1 * Math.random(), "highpass", 6000);
      }
    }),
  reveal: () => fx((d, t) => [392, 523, 659].forEach((f, i) => tone(d, f, t + i * 0.05, 0.9, "triangle", 0.15))),
};
