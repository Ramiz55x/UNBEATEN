// ──────────────────────────────────────────────────────────────
//  UNBEATEN – synthesized sound engine (no audio files → offline, tiny, safe)
//  Master chain:  voices → compressor → (dry + small-room reverb) → output
// ──────────────────────────────────────────────────────────────
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;

export const setSoundEnabled = (v: boolean) => {
  enabled = v;
};

function build(c: AudioContext) {
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 18;
  comp.ratio.value = 5;
  comp.attack.value = 0.004;
  comp.release.value = 0.18;

  master = c.createGain();
  master.gain.value = 0.9;
  master.connect(comp);

  // short synthetic room impulse → gives wood/bell a pleasant body
  const len = Math.floor(c.sampleRate * 0.55);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  const verb = c.createConvolver();
  verb.buffer = ir;
  const wet = c.createGain();
  wet.gain.value = 0.16;
  master.connect(verb).connect(wet).connect(comp);
  comp.connect(c.destination);
}

function ac(): AudioContext | null {
  if (!enabled) return null;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!ctx) {
      ctx = new AC();
      build(ctx);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** call once from any user gesture so mobile browsers unlock audio */
export function unlockAudio() {
  const c = ac();
  if (!c) return;
  const g = c.createGain();
  g.gain.value = 0;
  const o = c.createOscillator();
  o.connect(g).connect(c.destination);
  o.start();
  o.stop(c.currentTime + 0.01);
}

type Env = { a?: number; peak: number; dur: number };

function tone(freq: number, env: Env, type: OscillatorType = "sine", delay = 0, glideTo?: number) {
  const c = ac();
  if (!c || !master) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, glideTo), t + env.dur);
  const a = env.a ?? 0.006;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(env.peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + env.dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + env.dur + 0.03);
}

/** soft bell: fundamental + inharmonic partials */
function bell(freq: number, peak: number, dur: number, delay = 0) {
  tone(freq, { peak, dur }, "sine", delay);
  tone(freq * 2.76, { peak: peak * 0.35, dur: dur * 0.55 }, "sine", delay);
  tone(freq * 5.4, { peak: peak * 0.12, dur: dur * 0.3 }, "sine", delay);
}

/** filtered noise burst – the "tap" of a wooden piece on a wooden board */
function knock(opts: { dur: number; gain: number; freq: number; q?: number; delay?: number }) {
  const c = ac();
  if (!c || !master) return;
  const t = c.currentTime + (opts.delay ?? 0);
  const len = Math.floor(c.sampleRate * opts.dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = opts.freq;
  f.Q.value = opts.q ?? 1.1;
  const g = c.createGain();
  g.gain.value = opts.gain;
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

const vibrate = (ms: number | number[]) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
};

export const sfx = {
  move() {
    knock({ dur: 0.07, gain: 1.5, freq: 1500 });
    tone(190, { peak: 0.42, dur: 0.11 }, "sine", 0, 95);
    vibrate(8);
  },
  capture() {
    knock({ dur: 0.1, gain: 2.1, freq: 1100 });
    knock({ dur: 0.07, gain: 1.2, freq: 2600, delay: 0.035 });
    tone(150, { peak: 0.6, dur: 0.18 }, "triangle", 0, 70);
    vibrate(18);
  },
  castle() {
    sfx.move();
    setTimeout(() => sfx.move(), 110);
  },
  promote() {
    sfx.move();
    [660, 880, 1175, 1568].forEach((f, i) => bell(f, 0.1, 0.5, 0.08 + i * 0.07));
    vibrate([10, 30, 10]);
  },
  check() {
    bell(988, 0.16, 0.55);
    bell(740, 0.12, 0.6, 0.11);
    vibrate([14, 40, 14]);
  },
  select() {
    tone(1250, { peak: 0.07, dur: 0.045 }, "sine");
  },
  click() {
    tone(900, { peak: 0.09, dur: 0.05 }, "triangle", 0, 640);
  },
  error() {
    tone(130, { peak: 0.16, dur: 0.18 }, "square", 0, 90);
    vibrate(30);
  },
  nav() {
    knock({ dur: 0.04, gain: 0.7, freq: 2000 });
    tone(420, { peak: 0.1, dur: 0.06 }, "sine");
  },
  start() {
    [392, 494, 587, 784].forEach((f, i) => bell(f, 0.09, 0.7, i * 0.09));
  },
  win() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      bell(f, 0.14, 0.9, i * 0.11);
      tone(f / 2, { peak: 0.06, dur: 0.7 }, "triangle", i * 0.11);
    });
    bell(1568, 0.1, 1.4, 0.65);
    vibrate([20, 60, 20, 60, 40]);
  },
  lose() {
    [392, 349.23, 311.13, 261.63].forEach((f, i) => {
      tone(f, { peak: 0.17, dur: 0.7, a: 0.02 }, "sawtooth", i * 0.2);
      tone(f / 2, { peak: 0.1, dur: 0.8 }, "sine", i * 0.2);
    });
    vibrate([60, 40, 60]);
  },
  draw() {
    bell(523.25, 0.12, 0.7);
    bell(523.25, 0.1, 0.7, 0.24);
    bell(392, 0.09, 0.9, 0.48);
  },
};
