// ──────────────────────────────────────────────────────────────
//  UNBEATEN – synthesized chess sound engine (no audio files → offline, tiny, safe)
//  Wooden piece "tock" on a board, heavier capture, castling double-tap, soft check chime,
//  promotion sparkle, start / win / lose / draw jingles. Every move is slightly varied so it
//  never sounds mechanical.
//  Master chain:  voices → compressor → (dry + small-room reverb) → output
// ──────────────────────────────────────────────────────────────
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let enabled = true;

export const setSoundEnabled = (v: boolean) => {
  enabled = v;
};

function build(c: AudioContext) {
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 20;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.16;

  master = c.createGain();
  master.gain.value = 1;
  master.connect(comp);

  // short synthetic room → gives the wood a natural body
  const len = Math.floor(c.sampleRate * 0.4);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.6);
  }
  const verb = c.createConvolver();
  verb.buffer = ir;
  const wet = c.createGain();
  wet.gain.value = 0.12;
  master.connect(verb).connect(wet).connect(comp);
  comp.connect(c.destination);

  // one shared noise buffer (re-used by every knock)
  const nl = Math.floor(c.sampleRate * 0.25);
  noiseBuf = c.createBuffer(1, nl, c.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nl; i++) nd[i] = Math.random() * 2 - 1;
}

function ac(): AudioContext | null {
  if (!enabled) return null;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      build(ctx);
    }
    if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
    return ctx;
  } catch {
    return null;
  }
}

/** Mobile browsers only start audio inside a user gesture – call from touch / click / key events. */
export function unlockAudio() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!ctx) {
      ctx = new AC();
      build(ctx);
    }
    if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    const o = ctx.createOscillator();
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.02);
  } catch {
    /* ignore */
  }
}

/** keeps the context alive when the app comes back from the background */
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && ctx && ctx.state !== "running") void ctx.resume().catch(() => undefined);
  });
}

type Env = { a?: number; peak: number; dur: number };
const jitter = (amount = 0.06) => 1 + (Math.random() * 2 - 1) * amount;

function tone(freq: number, env: Env, type: OscillatorType = "sine", delay = 0, glideTo?: number) {
  const c = ac();
  if (!c || !master) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, glideTo), t + env.dur);
  const a = env.a ?? 0.004;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, env.peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + env.dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + env.dur + 0.03);
}

/** soft bell: fundamental + inharmonic partials */
function bell(freq: number, peak: number, dur: number, delay = 0) {
  tone(freq, { peak, dur }, "sine", delay);
  tone(freq * 2.76, { peak: peak * 0.3, dur: dur * 0.5 }, "sine", delay);
  tone(freq * 5.4, { peak: peak * 0.1, dur: dur * 0.28 }, "sine", delay);
}

/** filtered noise burst – the "tap" of a wooden piece on a wooden board */
function knock(opts: { dur: number; gain: number; freq: number; q?: number; delay?: number; type?: BiquadFilterType }) {
  const c = ac();
  if (!c || !master || !noiseBuf) return;
  const t = c.currentTime + (opts.delay ?? 0);
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = opts.type ?? "bandpass";
  f.frequency.value = opts.freq;
  f.Q.value = opts.q ?? 1.2;
  const g = c.createGain();
  g.gain.setValueAtTime(opts.gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.1);
  src.stop(t + opts.dur + 0.02);
}

/** a piece being set down on the board */
function place(strength = 1, delay = 0, pitch = 1) {
  const p = pitch * jitter(0.07);
  knock({ dur: 0.06, gain: 1.1 * strength, freq: 2200 * p, q: 0.9, delay });
  knock({ dur: 0.1, gain: 1.7 * strength, freq: 750 * p, q: 1.6, delay });
  tone(210 * p, { peak: 0.5 * strength, dur: 0.13, a: 0.002 }, "sine", delay, 105 * p);
  tone(420 * p, { peak: 0.12 * strength, dur: 0.07, a: 0.002 }, "triangle", delay, 300 * p);
}

const vibrate = (ms: number | number[]) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
};

export const sfx = {
  /** normal move (player) */
  move() {
    place(1, 0, 1);
    vibrate(8);
  },
  /** normal move (opponent) – a touch lower so you can hear who moved */
  opponent() {
    place(0.9, 0, 0.88);
    vibrate(6);
  },
  capture() {
    place(1.5, 0, 0.92);
    knock({ dur: 0.09, gain: 1.4, freq: 3200, q: 1.1, delay: 0.045 });
    tone(130, { peak: 0.55, dur: 0.2, a: 0.002 }, "triangle", 0.01, 62);
    vibrate(18);
  },
  castle() {
    place(1, 0, 1.05);
    place(0.9, 0.13, 0.9);
    vibrate([8, 40, 8]);
  },
  promote() {
    place(1, 0, 1);
    [784, 988, 1319, 1760].forEach((f, i) => bell(f, 0.07, 0.55, 0.1 + i * 0.07));
    vibrate([10, 30, 10]);
  },
  check() {
    bell(880, 0.13, 0.6);
    bell(660, 0.09, 0.7, 0.1);
    vibrate([14, 40, 14]);
  },
  select() {
    tone(1500, { peak: 0.05, dur: 0.035, a: 0.002 }, "sine");
    knock({ dur: 0.02, gain: 0.25, freq: 3500, q: 1 });
  },
  click() {
    tone(760, { peak: 0.07, dur: 0.05, a: 0.002 }, "triangle", 0, 560);
  },
  error() {
    tone(150, { peak: 0.14, dur: 0.14 }, "triangle", 0, 100);
    tone(112, { peak: 0.1, dur: 0.14 }, "triangle", 0.08, 80);
    vibrate(30);
  },
  nav() {
    knock({ dur: 0.035, gain: 0.5, freq: 2400, q: 1 });
    tone(520, { peak: 0.06, dur: 0.05, a: 0.002 }, "sine");
  },
  start() {
    place(0.8, 0, 0.8);
    [392, 523.25, 659.25].forEach((f, i) => bell(f, 0.07, 0.8, 0.12 + i * 0.1));
  },
  win() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      bell(f, 0.12, 0.9, i * 0.12);
      tone(f / 2, { peak: 0.05, dur: 0.7 }, "triangle", i * 0.12);
    });
    bell(1318.5, 0.09, 1.5, 0.55);
    vibrate([20, 60, 20, 60, 40]);
  },
  lose() {
    [392, 349.23, 311.13, 261.63].forEach((f, i) => {
      bell(f, 0.1, 0.9, i * 0.22);
      tone(f / 2, { peak: 0.07, dur: 0.8 }, "sine", i * 0.22);
    });
    vibrate([60, 40, 60]);
  },
  draw() {
    bell(523.25, 0.1, 0.8);
    bell(523.25, 0.08, 0.8, 0.26);
    bell(392, 0.08, 1, 0.52);
  },
  /** a new achievement was unlocked: short, soft chime */
  achieve() {
    [659.25, 880, 1174.7].forEach((f, i) => bell(f, 0.07, 0.7, i * 0.09));
    vibrate([12, 40, 12]);
  },
};
