// Career (#42): race timing and the AI opponents. No DOM: the timing is shared by the player's run (App race mode)
// and the opponents, who drive the same core headless (Drivetrain + EngineSimulator, as tests/core/vehicle-run.ts).
import { Drivetrain, EngineSimulator, defaultInputs, summarize } from "../core/index.ts";
import type { CarSetup, PartCondition, RoadSurface, Terrain } from "../core/index.ts";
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

/** Hill climb: time from green plus penalty seconds minus the car's own index time, lower = better. */
export function hillScore(timeS: number, penaltyS: number, indexS: number): number {
  return timeS + penaltyS - indexS;
}

/**
 * Efficiency challenge: consumption per 100 km (l or kWh, the field shares one kind) plus 0,3 per started 10 s
 * over the time limit (forgiving: a minute late costs ≈ 2 l/100 km), lower = better.
 */
export function ecoScore(per100: number, timeS: number, limitS: number): number {
  return per100 + 0.3 * Math.ceil(Math.max(0, timeS - limitS) / 10 - 1e-9);
}

/** Consumption per 100 km from what was used over the distance (l or kWh); 99 below 100 m (no meaningful value). */
export function per100km(used: number, km: number): number {
  return km < 0.1 ? 99 : (Math.max(0, used) / km) * 100;
}

// --- hill climb: Alpenpass with hairpins --------------------------------------------------------------------------

export interface Corner {
  atM: number;
  /** Radius, m. */
  radiusM: number;
  name: string;
}

/**
 * The Alpenpass hill climb on the "alps" profile from its valley floor (terrain.ts: 1070 m, the grade grows to ≈ 8 %).
 * Hairpins as speed limits (#42 epic: "Kurven als Tempolimit"); pass roads have hairpin radii of 10–20 m [S: RAL
 * 2008, Kehren r ≥ 10 m].
 */
export const HILL_CORNERS: Corner[] = [
  { atM: 900, radiusM: 40, name: "Mühlenkurve" },
  { atM: 1800, radiusM: 15, name: "Kehre 1" },
  { atM: 2700, radiusM: 25, name: "Galerie" },
  { atM: 3500, radiusM: 12, name: "Kehre 2" },
  { atM: 4300, radiusM: 18, name: "Kehre 3" },
  { atM: 5200, radiusM: 30, name: "Lärchenbogen" },
  { atM: 6200, radiusM: 12, name: "Kehre 4" },
  { atM: 7100, radiusM: 20, name: "Passhöhe" },
];
export const HILL_ROUTE: Terrain = "alps";
/** Corner taken more than 10 % over its limit: off into the gravel, 5 s penalty. */
export const CORNER_TOLERANCE = 1.1;
export const CORNER_PENALTY_S = 5;

/** Highest speed through a flat corner, km/h: v = √(μ·g·r) (friction circle, no banking) [S: Mitschke/Wallentowitz, Dynamik der Kraftfahrzeuge]. */
export function cornerLimitKmh(radiusM: number, grip: number): number {
  return Math.sqrt(Math.max(0, grip) * 9.81 * radiusM) * 3.6;
}

/** Penalty for passing a corner at this speed, s. */
export function cornerPenalty(kmh: number, radiusM: number, grip: number): number {
  return kmh > cornerLimitKmh(radiusM, grip) * CORNER_TOLERANCE ? CORNER_PENALTY_S : 0;
}

/** Efficiency challenge: 6 km Mittelgebirge with a time limit (≈ 50 km/h average, country road with villages). */
export const ECO = { route: "hills" as Terrain, distM: 6000, limitS: 430 };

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
  /** Time from the start to `distM`, s (Infinity = not reached). */
  timeS: number;
  /** Fuel used, l. */
  fuelL: number;
  /** Corner penalties, s (hill climb). */
  penaltyS: number;
}

export interface BotOpts {
  distM: number;
  shiftShare?: number;
  stage?: TuningStage;
  gripFactor?: number;
  maxS?: number;
  route?: Terrain;
  surface?: RoadSurface;
  corners?: Corner[];
  /** Eco driver: holds this speed with a light foot and early shifts (efficiency challenge). */
  ecoKmh?: number;
  /** Condition of the parts 0 … 1 (issue #191); a new car without it. */
  cond?: { engine: number } & PartCondition;
  /** Realism level (issue #66); default "real". */
  damage?: "real" | "lenient" | "off";
}

/**
 * Drives one car headless: full throttle from standstill (manual: shift at `shiftShare` of the limiter; a test
 * driver's traction control on the slip, tests/core/vehicle-run.ts) until `distM`. Reaction is added by the caller.
 * Corners: brakes in time to 95 % of the corner limit (planned at 6 m/s²) and shifts down; eco: a P controller on
 * `ecoKmh` with shifts at 40 % of the limiter.
 */
export function botRun(setup: CarSetup, engineId: string, opts: BotOpts): BotRun {
  const base = libraryConfig(engineId);
  const cfg = opts.stage ? applyTuningStage(base, opts.stage).config : base;
  const sim = new EngineSimulator(cfg);
  const dt = new Drivetrain(cfg, summarize(cfg));
  dt.applyCar(setup);
  dt.setAssists({ asr: false, esp: false });
  if (opts.cond) {
    sim.setCondition(opts.cond.engine);
    dt.setCondition(opts.cond);
  }
  // the route first: setEnvironment sets the surface from the weather
  if (opts.route && opts.route !== "static") dt.setEnvironment({ terrain: opts.route });
  if ((opts.gripFactor !== undefined && opts.gripFactor !== 1) || opts.surface) dt.setSurface(opts.surface ?? "dry", opts.gripFactor ?? 1);
  const inp = { ...defaultInputs(), ignition: true, starter: true, startWarm: true, dynoMode: "vehicle" as const, damage: opts.damage };
  if (opts.damage) dt.setDamageLevel(opts.damage);
  const h = 1 / 60;
  let fuelL = 0;
  const step = (pedal: number, tc = 1, brake = 0) => {
    const vehicle = dt.inputs(h, sim.state, pedal, brake);
    const s = sim.step(h, { ...inp, vehicle, pedal: dt.effectivePedal(pedal) * tc });
    fuelL += (s.fuelFlowLh * h) / 3600;
  };
  for (let i = 0; i < 90; i++) step(0, 1, 1);
  inp.starter = false;
  for (let i = 0; i < 150; i++) step(0, 1, 1);
  dt.setPosition(0);
  fuelL = 0;
  const eco = opts.ecoKmh !== undefined;
  const shiftRpm = eco ? cfg.revLimitRpm * 0.4 : cfg.revLimitRpm * (opts.shiftShare ?? 0.985) - 120;
  const downRpm = cfg.revLimitRpm * (eco ? 0.22 : 0.45);
  const timer = new DragTimer(Math.min(QUARTER_M, opts.distM));
  const corners = [...(opts.corners ?? [])].sort((a, b) => a.atM - b.atM);
  let tc = 1;
  let vmax = 0;
  let timeS = Infinity;
  let penaltyS = 0;
  let prevPos = 0;
  let launched = false;
  for (let i = 0; i < (opts.maxS ?? 150) * 60; i++) {
    const ds = dt.state;
    const kmh = ds.speedKmh;
    const pos = ds.positionM ?? 0;
    const next = corners.find((c) => c.atM > pos);
    const target = next ? 0.95 * cornerLimitKmh(next.radiusM, ds.grip) : Infinity;
    const v = kmh / 3.6;
    const vt = target / 3.6;
    const braking = !!next && v > vt && next.atM - pos <= (v * v - vt * vt) / (2 * 6) + v * 0.3;
    if (ds.type === "manual" && !ds.shifting && ds.clutch > 0.95) {
      if (sim.state.rpm > shiftRpm && ds.gear < ds.gearCount && !braking) dt.shift(1);
      else if (sim.state.rpm < downRpm && ds.gear > 1 && launched) dt.shift(-1);
    }
    if (kmh > 15) launched = true;
    const slip = sim.state.wheelSlip ?? 0;
    tc = Math.min(1, Math.max(0.5, tc + h * (slip > 0.1 ? (-3 * (slip - 0.1)) / 0.1 : 10)));
    const pedal = braking ? 0 : eco ? Math.min(0.7, Math.max(kmh < 5 ? 0.35 : 0, 0.25 + 0.06 * (opts.ecoKmh! - kmh))) : 1;
    step(pedal, tc, braking ? 0.6 : 0);
    const now = dt.state.positionM ?? 0;
    for (const c of corners) if (prevPos < c.atM && now >= c.atM) penaltyS += cornerPenalty(dt.state.speedKmh, c.radiusM, dt.state.grip);
    prevPos = now;
    vmax = Math.max(vmax, dt.state.speedKmh);
    timer.feed((i + 1) * h, now);
    if (now >= opts.distM) {
      timeS = (i + 1) * h;
      break;
    }
  }
  return { drag: timer.result, vmaxKmh: vmax, timeS, fuelL, penaltyS };
}

const cache = new Map<string, BotRun>();

/** Course of a race type: distance, route, corners, surface (`distM` overrides the standard distance). */
export function courseOf(type: RaceType, distM?: number, surface?: RoadSurface): BotOpts {
  if (type === "hill") return { distM: distM ?? HILL_DIST_M, route: HILL_ROUTE, corners: HILL_CORNERS.filter((c) => c.atM < (distM ?? HILL_DIST_M)), surface, maxS: 900 };
  if (type === "efficiency") return { distM: ECO.distM, route: ECO.route, surface, maxS: 900 };
  return { distM: type === "drag" ? QUARTER_M : VMAX_DIST_M, surface };
}

/** The opponent's run, simulated once per session and cached (the same core as the player). */
export function cachedBotRun(carId: string, type: RaceType, shiftShare = 0.985, more: { ecoKmh?: number; distM?: number; surface?: RoadSurface } = {}): BotRun {
  const key = `${carId}|${type}|${shiftShare.toFixed(3)}|${more.ecoKmh ?? ""}|${more.distM ?? ""}|${more.surface ?? ""}`;
  let r = cache.get(key);
  if (!r) {
    const car = VEHICLE_LIBRARY.find((c) => c.id === carId)!;
    r = botRun(car.setup, car.engineId, { ...courseOf(type, more.distM, more.surface), shiftShare, ecoKmh: type === "efficiency" ? (more.ecoKmh ?? 60) : undefined });
    cache.set(key, r);
  }
  return r;
}

/** Standard length of the Alpenpass hill climb, m (the season finale runs further, over the pass). */
export const HILL_DIST_M = 6000;

/** Length of the Vmax straight, m. */
export const VMAX_DIST_M = 3000;

/**
 * A car's index: the stock car with a perfect test driver (drag ET in s, Vmax in km/h, hill time in s with its
 * penalties, on the event's distance and surface). The efficiency challenge has none: litres are litres.
 */
export function indexOf(carId: string, type: RaceType, distM?: number, surface?: RoadSurface): number {
  if (type === "efficiency") return 0;
  const r = cachedBotRun(carId, type, 0.985, { distM, surface });
  return type === "drag" ? (r.drag?.etS ?? 99) : type === "vmax" ? r.vmaxKmh : r.timeS + r.penaltyS;
}

export interface FieldEntry {
  name: string;
  carName: string;
  /** Drag/hill: s over the index (lower wins). Vmax: share of the index (higher wins). Efficiency: per 100 km + penalty. */
  score: number;
  drag?: DragResult;
  vmaxKmh?: number;
  /** Hill and efficiency: time from green, s; penalty seconds (hill). */
  timeS?: number;
  penaltyS?: number;
  /** Efficiency: consumption per 100 km. */
  per100?: number;
  player?: boolean;
}

/** Eco target speed of a driver, km/h: 52 … 72, from its own seeded stream (the v1 fields stay as they were). */
export function ecoKmhOf(seed: string, k: number): number {
  const r = seeded(`${seed}|eco|${k}`);
  return Math.round(52 + 20 * r());
}

/** One opponent's entry (also the rival's): his car on the course, his driver, scored like the player. */
export function entryOf(name: string, carId: string, driver: Pick<Driver, "shiftShare" | "reactionS"> & { ecoKmh?: number }, type: RaceType, more: { distM?: number; surface?: RoadSurface } = {}): FieldEntry {
  const carName = VEHICLE_LIBRARY.find((c) => c.id === carId)?.name ?? carId;
  const share = Math.round(driver.shiftShare * 200) / 200;
  const r = cachedBotRun(carId, type, share, { ...more, ecoKmh: type === "efficiency" ? driver.ecoKmh : undefined });
  if (type === "vmax") return { name, carName, vmaxKmh: r.vmaxKmh, score: vmaxScore(r.vmaxKmh, indexOf(carId, "vmax")) };
  if (type === "hill") {
    const timeS = driver.reactionS + r.timeS;
    return { name, carName, timeS, penaltyS: r.penaltyS, score: hillScore(timeS, r.penaltyS, indexOf(carId, "hill", more.distM, more.surface)) };
  }
  if (type === "efficiency") {
    const per100 = per100km(r.fuelL, ECO.distM / 1000);
    return { name, carName, timeS: r.timeS, per100, score: ecoScore(per100, r.timeS, ECO.limitS) };
  }
  // reaction as the player's: the driver's reflex plus the car's own time to roll out of the stage beam
  const d = r.drag ?? { sixtyFtS: 99, etS: 99, trapKmh: 0, reactionS: 0 };
  const drag = { ...d, reactionS: driver.reactionS + d.reactionS };
  return { name, carName, drag, score: dragScore(drag, indexOf(carId, "drag")) };
}

/** The opponents' entries of an event (deterministic: same seed, same field, same results). */
export function opponentEntries(playerCarId: string, seed: string, type: RaceType, count = 4, more: { distM?: number; surface?: RoadSurface } = {}): FieldEntry[] {
  return opponentsFor(playerCarId, seed, count).map((o, k) => entryOf(o.driver.name, o.carId, { ...o.driver, ecoKmh: ecoKmhOf(seed, k) }, type, more));
}

/** Places 1 … n: Vmax highest score first, all others lowest first. Returns the sorted field. */
export function rank(entries: FieldEntry[], type: RaceType): FieldEntry[] {
  return [...entries].sort((a, b) => (type === "vmax" ? b.score - a.score : a.score - b.score));
}
