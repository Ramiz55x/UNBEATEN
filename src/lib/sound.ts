// Tiny synthesized sound engine (no audio files → works offline, zero assets)
let ctx: AudioContext | null = null;
let enabled = true;

export const setSoundEnabled = (v: boolean) => {
  enabled = v;
};

function ac(): AudioContext | null {
  if (!enabled) return null;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!ctx) ctx = new AC();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function thump(freq: number, dur: number, gain: number, type: OscillatorType = "sine", delay = 0) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.45), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function click(dur: number, gain: number, cutoff: number) {
  const c = ac();
  if (!c) return;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = cutoff;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination);
  src.start();
}

export const sfx = {
  move() {
    click(0.07, 0.9, 1800);
    thump(220, 0.09, 0.35, "triangle");
  },
  capture() {
    click(0.12, 1.2, 3200);
    thump(150, 0.16, 0.5, "triangle");
  },
  check() {
    thump(880, 0.18, 0.18, "sine");
    thump(660, 0.22, 0.18, "sine", 0.09);
  },
  castle() {
    sfx.move();
    setTimeout(() => sfx.move(), 90);
  },
  start() {
    [392, 523, 659].forEach((f, i) => thump(f, 0.35, 0.16, "sine", i * 0.09));
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => thump(f, 0.5, 0.18, "triangle", i * 0.12));
  },
  lose() {
    [392, 330, 262, 196].forEach((f, i) => thump(f, 0.55, 0.2, "sawtooth", i * 0.16));
  },
  draw() {
    [440, 440].forEach((f, i) => thump(f, 0.4, 0.15, "sine", i * 0.18));
  },
};
