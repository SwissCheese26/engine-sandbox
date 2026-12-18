// "Furz-Modus" (#108 Tesla extras, Easter egg): a short procedural raspberry, no samples. Off by default
// (Einstellungen). A buzzy pulse wave whose pitch sags and wobbles (lip/sphincter flutter ≈ 15 … 30 Hz) through a low
// pass, with a little breath noise; each one a bit different. Plays in its own AudioContext from a user gesture.

export interface FartVoice {
  /** Start and end pitch, Hz; flutter rate, Hz; length, s; low-pass cutoff, Hz; breath noise level 0 … 1. */
  f0: number;
  f1: number;
  flutterHz: number;
  durS: number;
  cutoffHz: number;
  noise: number;
}

/** Parameters from a random number in 0 … 1 (deterministic for tests). */
export function fartVoice(r: number): FartVoice {
  const x = Math.min(1, Math.max(0, r));
  return { f0: 95 + 70 * x, f1: 55 + 25 * (1 - x), flutterHz: 16 + 14 * x, durS: 0.45 + 0.6 * (1 - x), cutoffHz: 700 + 600 * x, noise: 0.15 + 0.2 * x };
}

type Ctor = new () => AudioContext;
let ctx: AudioContext | null = null;

/** Plays one; `volume` 0 … 1 (the sound setting). Silently does nothing without Web Audio. */
export function playFart(volume: number, r = Math.random()): void {
  const g = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  const C = g.AudioContext ?? g.webkitAudioContext;
  if (!C || volume <= 0) return;
  ctx ??= new C();
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  const v = fartVoice(r);
  const t = ctx.currentTime + 0.01;
  const end = t + v.durS;
  const osc = ctx.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(v.f0, t);
  osc.frequency.exponentialRampToValueAtTime(v.f1, end);
  // flutter: amplitude modulation by a square-ish LFO
  const lfo = ctx.createOscillator();
  lfo.type = "square";
  lfo.frequency.value = v.flutterHz;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.45;
  const am = ctx.createGain();
  am.gain.value = 0.55;
  lfo.connect(lfoGain).connect(am.gain);
  // breath noise
  const len = Math.ceil(ctx.sampleRate * v.durS);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * v.noise;
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(v.cutoffHz, t);
  lp.frequency.exponentialRampToValueAtTime(v.cutoffHz * 0.5, end);
  lp.Q.value = 4;
  const env = ctx.createGain();
  const peak = 0.5 * Math.min(1, volume);
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(peak, t + 0.03);
  env.gain.setValueAtTime(peak, end - 0.12);
  env.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(am);
  noise.connect(am);
  am.connect(lp).connect(env).connect(ctx.destination);
  for (const n of [osc, lfo, noise]) {
    n.start(t);
    n.stop(end + 0.02);
  }
}
