// Career (#42): race timing and the AI opponents. No DOM: the timing is shared by the player's run (App race mode)
// and the opponents, who drive the same core headless (Drivetrain + EngineSimulator, as tests/core/vehicle-run.ts).
import { Drivetrain, EngineSimulator, defaultInputs, summarize } from "../core/index.ts";
import type { CarSetup } from "../core/index.ts";
import { libraryConfig } from "./engine-library.ts";
import { applyTuningStage, type TuningStage } from "./tuning.ts";
import { VEHICLE_LIBRARY, type LibraryCar } from "./vehicle-library.ts";

/** Quarter mile, m (1320 ft). NHRA Rulebook, General Regulations: track 1320 ft, 60-ft and 1000-ft increments. */
export const QUARTER_M = 402.336;
/** 60-ft split, m. */
export const SIXTY_FT_M = 18.288;
/** Speed trap: average speed over the last 66 ft before the finish (NHRA timing system), m. */
export const TRAP_M = 20.117;
/** Stage beam rollout: the run starts when the car has rolled this far (≈ 1 ft, NHRA staging) [S], m. */
export const ROLLOUT_M = 0.3;

export type RaceType = "drag" | "vmax" | "hill" | "efficiency";

export interface DragResult {
  /** Green light to leaving the stage beam, s; negative = left before green (red light). */
  reactionS: number;
  sixtyFtS: number;
  /** Elapsed time from leaving the stage beam to the finish, s. */
  etS: number;
  /** Average speed over the last 66 ft, km/h. */
  trapKmh: number;
}

/**
 * Drag timing from samples (time since green, negative before it; position from the starting line). Crossing times are interpolated linearly between
 * frames, so 60 Hz frames still give hundredths.
 */
export class DragTimer {
  private prev: { t: number; m: number } | null = null;
  private start: number | null = null;
  private t60: number | null = null;
  private tTrap: number | null = null;
  result: DragResult | null = null;

  constructor(private distM = QUARTER_M) {}

  feed(t: number, posM: number): DragResult | null {
    if (this.result) return this.result;
    const p = this.prev;
    this.prev = { t, m: posM };
    if (!p) return null;
    const cross = (x: number) => (p.m < x && posM >= x ? p.t + ((x - p.m) / (posM - p.m)) * (t - p.t) : null);
    this.start ??= cross(ROLLOUT_M);
    if (this.start === null) return null;
    // the 60-ft beam stands 60 ft from the starting line (NHRA), not 60 ft after the rollout
    this.t60 ??= cross(SIXTY_FT_M);
    this.tTrap ??= cross(this.distM - TRAP_M);
    const fin = cross(this.distM);
    if (fin === null || this.t60 === null || this.tTrap === null) return null;
    this.result = {
      reactionS: this.start,
      sixtyFtS: this.t60 - this.start,
      etS: fin - this.start,
      trapKmh: (TRAP_M / Math.max(1e-3, fin - this.tTrap)) * 3.6,
    };
    return this.result;
  }
}

/** Index race (NHRA Stock/Super Stock: every car races its own index): lower = better; reaction counts. */
export function dragScore(r: DragResult, indexS: number): number {
  return r.reactionS + r.etS - indexS;
}

/** Vmax run: the best speed on the straight as a share of the car's own reference (index), higher = better. */
export function vmaxScore(vmaxKmh: number, indexKmh: number): number {
  return vmaxKmh / Math.max(1, indexKmh);
}

// --- opponents ---------------------------------------------------------------------------------------------------

/** Deterministic PRNG (mulberry32), so an event always gets the same field. */
export function seeded(seed: string): () => number {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Combustion cars of the library the career races with (Diesel and Benziner, v0.1). */
export function careerCars(): LibraryCar[] {
  return VEHICLE_LIBRARY.filter((c) => (c.setup.kind ?? "car") === "car" && !c.setup.ev && !c.setup.hybrid);
}

/** Power-to-weight, kW per tonne, from the engine's simulated peak power. */
export function kwPerTonne(car: LibraryCar): number {
  return (summarize(libraryConfig(car.engineId)).peakPowerKw / car.setup.vehicle.massKg) * 1000;
}

export interface Driver {
  name: string;
  /** Shift point as a share of the rev limit (manual gearboxes). */
  shiftShare: number;
  /** Reaction to green, s. */
  reactionS: number;
}

export interface Opponent {
  carId: string;
  carName: string;
  driver: Driver;
}

const NAMES = ["Mehmet", "Jana", "Lukas", "Svenja", "Tobi", "Olga", "Ben", "Katrin", "Marco", "Aylin"];

/** 3–5 opponents of the nearest power-to-weight class (the player's own model is allowed), fixed per seed. */
export function opponentsFor(playerCarId: string, seed: string, count = 4): Opponent[] {
  const me = careerCars().find((c) => c.id === playerCarId);
  const ref = me ? kwPerTonne(me) : 60;
  const r = seeded(seed);
  const field = careerCars().map((c) => ({ c, d: Math.abs(Math.log(kwPerTonne(c) / ref)) })).sort((a, b) => a.d - b.d || a.c.id.localeCompare(b.c.id));
  const n = Math.max(3, Math.min(5, count));
  const names = [...NAMES];
  return field.slice(0, n).map(({ c }) => ({
    carId: c.id,
    carName: c.name,
    driver: {
      name: names.splice(Math.floor(r() * names.length), 1)[0]!,
      shiftShare: 0.9 + 0.1 * r(),
      reactionS: 0.2 + 0.35 * r(),
    },
  }));
}

export interface BotRun {
  drag: DragResult | null;
  vmaxKmh: number;
}

/**
 * Drives one car headless: full throttle from standstill (manual: shift at `shiftShare` of the limiter; a test
 * driver's traction control on the slip, tests/core/vehicle-run.ts) until `distM`. Reaction is added by the caller.
 */
export function botRun(setup: CarSetup, engineId: string, opts: { distM: number; shiftShare?: number; stage?: TuningStage; gripFactor?: number; maxS?: number }): BotRun {
  const base = libraryConfig(engineId);
  const cfg = opts.stage ? applyTuningStage(base, opts.stage).config : base;
  const sim = new EngineSimulator(cfg);
  const dt = new Drivetrain(cfg, summarize(cfg));
  dt.applyCar(setup);
  dt.setAssists({ asr: false, esp: false });
  if (opts.gripFactor !== undefined && opts.gripFactor !== 1) dt.setSurface("dry", opts.gripFactor);
  const inp = { ...defaultInputs(), ignition: true, starter: true, startWarm: true, dynoMode: "vehicle" as const };
  const h = 1 / 60;
  const step = (pedal: number, tc = 1, brake = 0) => {
    const vehicle = dt.inputs(h, sim.state, pedal, brake);
    sim.step(h, { ...inp, vehicle, pedal: dt.effectivePedal(pedal) * tc });
  };
  for (let i = 0; i < 90; i++) step(0, 1, 1);
  inp.starter = false;
  for (let i = 0; i < 150; i++) step(0, 1, 1);
  dt.setPosition(0);
  const shiftRpm = cfg.revLimitRpm * (opts.shiftShare ?? 0.985) - 120;
  const timer = new DragTimer(Math.min(QUARTER_M, opts.distM));
  let tc = 1;
  let vmax = 0;
  for (let i = 0; i < (opts.maxS ?? 150) * 60; i++) {
    const ds = dt.state;
    if (ds.type === "manual" && sim.state.rpm > shiftRpm && !ds.shifting && ds.clutch > 0.95 && ds.gear < ds.gearCount) dt.shift(1);
    const slip = sim.state.wheelSlip ?? 0;
    tc = Math.min(1, Math.max(0.5, tc + h * (slip > 0.1 ? (-3 * (slip - 0.1)) / 0.1 : 10)));
    step(1, tc);
    vmax = Math.max(vmax, dt.state.speedKmh);
    const pos = dt.state.positionM ?? 0;
    timer.feed((i + 1) * h, pos);
    if (pos >= opts.distM) break;
  }
  return { drag: timer.result, vmaxKmh: vmax };
}

const cache = new Map<string, BotRun>();

/** The opponent's run, simulated once per session and cached (the same core as the player). */
export function cachedBotRun(carId: string, type: "drag" | "vmax", shiftShare = 0.985): BotRun {
  const key = `${carId}|${type}|${shiftShare.toFixed(3)}`;
  let r = cache.get(key);
  if (!r) {
    const car = VEHICLE_LIBRARY.find((c) => c.id === carId)!;
    r = botRun(car.setup, car.engineId, { distM: type === "drag" ? QUARTER_M : VMAX_DIST_M, shiftShare });
    cache.set(key, r);
  }
  return r;
}

/** Length of the Vmax straight, m. */
export const VMAX_DIST_M = 3000;

/** A car's index: the stock car with a perfect test driver (drag ET in s, or Vmax in km/h). */
export function indexOf(carId: string, type: "drag" | "vmax"): number {
  const r = cachedBotRun(carId, type);
  return type === "drag" ? (r.drag?.etS ?? 99) : r.vmaxKmh;
}

export interface FieldEntry {
  name: string;
  carName: string;
  /** Drag: reaction + ET − index (s, lower wins). Vmax: share of the index (higher wins). */
  score: number;
  drag?: DragResult;
  vmaxKmh?: number;
  player?: boolean;
}

/** The opponents' entries of an event (deterministic: same seed, same field, same results). */
export function opponentEntries(playerCarId: string, seed: string, type: "drag" | "vmax", count = 4): FieldEntry[] {
  return opponentsFor(playerCarId, seed, count).map((o) => {
    const r = cachedBotRun(o.carId, type, Math.round(o.driver.shiftShare * 200) / 200);
    if (type === "vmax") return { name: o.driver.name, carName: o.carName, vmaxKmh: r.vmaxKmh, score: vmaxScore(r.vmaxKmh, indexOf(o.carId, "vmax")) };
    // reaction as the player's: the driver's reflex plus the car's own time to roll out of the stage beam
    const d = r.drag ?? { sixtyFtS: 99, etS: 99, trapKmh: 0, reactionS: 0 };
    const drag = { ...d, reactionS: o.driver.reactionS + d.reactionS };
    return { name: o.driver.name, carName: o.carName, drag, score: dragScore(drag, indexOf(o.carId, "drag")) };
  });
}

/** Places 1 … n: drag lowest score first, Vmax highest first. Returns the sorted field. */
export function rank(entries: FieldEntry[], type: "drag" | "vmax"): FieldEntry[] {
  return [...entries].sort((a, b) => (type === "drag" ? a.score - b.score : b.score - a.score));
}
