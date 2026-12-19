/**
 * Real-time transient simulator (mean value engine model with crank train dynamics).
 * docs/research/diesel.md §3.11 (inertia, starter, idle governor, stall), petrol.md §3.3 (manifold filling),
 * §3.6 (knock control), §3.4 (overrun fuel cut). Turbo, thermal and limits via subsystems.ts (issue #4).
 * Fixed internal step of 1 ms for the fast states (crank speed, manifold pressure, controllers);
 * turbo, thermal and limits are advanced once per call (they sub-step internally). No DOM.
 */
import { R_AIR, steadyManifoldRatio, throttlePsi, volumetricEfficiency } from "./airpath.ts";
import { dieselFires } from "./combustion-diesel.ts";
import { engineBrakeTorqueNm } from "./engine-brake.ts";
import { chokeLimitedUpKpa, evaluateCycle, fullLoadAt, getModel, knockBoostCutBar, manifoldTempK, newOpPoint, torqueLimitCaps } from "./cycle.ts";
import type { CycleOut, Model, OpPoint } from "./cycle.ts";
import { compressionLoss } from "./condition.ts";
import { displacementLiters, meanPistonSpeed } from "./geometry.ts";
import { createLimitTracker, evaluateLimits, oilPressureBar, stepThermal, stepTurbo } from "./subsystems.ts";
import type { LimitTracker, ThermalState, TurboState } from "./subsystems.ts";
import { isAirCooled } from "./thermal.ts";
import { PEAK_SLIP, SLIDE_FACTOR, tyreForceFactor } from "./tyres.ts";
import { HOLD_ROLL_G, holdCapN } from "./parking-brake.ts";
import { BRAKE_MAX_G, drivenAxleLoadN, drivenBrakeN as drivenBrakeForceN, wheelieLimitN } from "./vehicle.ts";
/** Re-exported for electric.ts (issue #108); the constant lives in vehicle.ts since #104. */
export { BRAKE_MAX_G };
import type { EngineConfig, EngineState, SimInputs, VehicleCoupling, Warning } from "./types.ts";
import { converterTorques } from "./converter.ts";
import {
  CAT_HEAT_MAX_S, CAT_HEAT_MIN_S, CAT_HEAT_RETARD_DEG, COLD_START_COOLANT_C, IDLE_RAMP_S, POST_INJ_SHARE, catHeatIdleRpm, fastIdleAddRpm,
  catTauS, conversionHeatC, hasCatHeating, lightOffC, postInjectionDeltaC,
} from "./cold-start.ts";

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const fin = (x: number, fallback: number) => (Number.isFinite(x) ? x : fallback);
const RPM_PER_RADS = 30 / Math.PI;
const H = 0.001; // internal step [s]
/** Largest dt handled per call; longer frames (tab in background) are clamped. */
const MAX_DT = 0.25;
/**
 * Ignition retard of an armed launch control on petrol turbo engines, °CA from the calibrated spark [S]: Haltech
 * ("How Launch Control Works") fires at ≈ 20° ATDC or later; full-load spark is ≈ 15° BTDC → ≈ 35° retard.
 * petrol.md §3.5 (η_ign) and §3.10 (EGT rises with late spark) turn it into less torque and more turbine energy.
 */
const LAUNCH_RETARD_DEG = 35;

/**
 * Overrun afterfire calibrations (issue #16) [S, tuner maps]: fuel share of the stoichiometric air charge and the
 * intensity handed to the sound engine. Active above idle + 500 1/min, faded in over the next 500 1/min.
 */
/**
 * `throttle`: pops maps crack the throttle open in overrun so there is oxygen for the afterfire, expressed as a
 * multiple of the idle throttle feed-forward (less engine braking as a side effect, as on real pops maps).
 */
const POPS: Record<"mild" | "popcorn" | "brutal", { fuel: number; intensity: number; throttle: number }> = {
  mild: { fuel: 0.17, intensity: 0.35, throttle: 0.6 },
  popcorn: { fuel: 0.25, intensity: 0.65, throttle: 1.0 },
  brutal: { fuel: 0.4, intensity: 1, throttle: 1.5 },
};
/** Catalyst substrate temperature from which ageing accelerates sharply [S: cordierite/washcoat ≈ 900 … 1000 °C]. */
const CAT_OVERHEAT_C = 900;

interface Internal {
  rpm: number;
  crank: number;
  pManKpa: number;
  turbo: TurboState;
  thermal: ThermalState;
  knockRetard: number;
  idleI: number;
  dynoI: number;
  running: boolean;
  /** Engine may combust: armed by the starter, cleared by stall / ignition off / damage. */
  armed: boolean;
  stallT: number;
  stalled: boolean;
  limiterCut: boolean;
  boostCut: number;
  relLoad: number;
  load: number;
  initialised: boolean;
  wear: number;
  destroyed: boolean;
  /** Vehicle speed m/s (dynoMode "vehicle"). */
  vSpeed: number;
  /** Catalyst substrate temperature °C (issue #16, only tracked with exhaust.catalyst). */
  catC: number;
  /**
   * Cold start (issue #135): catalyst modelled with its thermal mass (false = warm start, old issue #16 path), time
   * since the engine runs, catalyst heating latched at the start, ramped idle offset 1/min.
   */
  coldCat: boolean;
  runT: number;
  catHeat: boolean;
  idleAdd: number;
  /** Issue #22: driven-wheel circumferential speed m/s, wheel spin / locked flags, last tyre force and acceleration. */
  vWheel: number;
  spin: boolean;
  locked: boolean;
  tyreF: number;
  aLong: number;
  /**
   * Issue #23: circumferential speed of the braked wheels (lumped, all four), m/s; ABS brake force N (the modulated
   * pressure), the force at the last pressure release, release phase flag, time since the last ABS cycle, cycle counter.
   */
  vBrk: number;
  absF: number;
  absRef: number;
  absRelease: boolean;
  absT: number;
  absCycles: number;
  grip: number;
}

/**
 * Shared longitudinal dynamics (issue #108): the EvSimulator drives the same vehicle model (tyres, brakes, ABS,
 * gradient, aero) with its motor as the "engine". Only the vehicle part of the state is used there.
 */
export type VehicleBody = Internal;
export function createVehicleBody(ambientC = 20): VehicleBody {
  return {
    rpm: 0, crank: 0, pManKpa: 101.325, turbo: { shaftRpm: 0, boostBar: 0 }, thermal: { coolantC: ambientC, oilC: ambientC, egtC: ambientC },
    knockRetard: 0, idleI: 0, dynoI: 0, running: false, armed: false, stallT: 0, stalled: false, limiterCut: false, relLoad: 0, load: 0,
    boostCut: 0, initialised: true, wear: 0, destroyed: false, vSpeed: 0, catC: ambientC, coldCat: false, runT: 0, catHeat: false, idleAdd: 0, vWheel: 0, spin: false, locked: false, tyreF: 0,
    aLong: 0, vBrk: 0, absF: 0, absRef: 0, absRelease: false, absT: 9, absCycles: 0, grip: 1,
  };
}

/** Steady idle command (feed-forward for the idle governor) found by bisection at warm conditions. */
function idleFeedForward(m: Model): number {
  const cfg = m.cfg;
  const op = newOpPoint();
  op.rpm = cfg.idleRpm;
  op.loadPrev = 0;
  op.TManK = manifoldTempK(m, 0, 20);
  let lo = 0;
  let hi = m.fuel === "diesel" ? 1 : 0.5;
  for (let i = 0; i < 30; i++) {
    const u = 0.5 * (lo + hi);
    setCommand(m, op, u, 0, cfg.idleRpm, op.TManK);
    const o = evaluateCycle(m, op);
    if (o.torqueNm > 0) hi = u;
    else lo = u;
  }
  return 0.5 * (lo + hi);
}

/** Petrol: steady manifold pressure for throttle φ (used for feed-forward only). */
function setCommand(m: Model, op: OpPoint, u: number, boostBar: number, rpm: number, TManK: number) {
  if (m.fuel === "diesel") {
    op.fuelCmd = u;
    op.pManKpa = op.ambientKpa - 2 + 100 * boostBar;
  } else {
    const pUp = op.ambientKpa - 2 + 100 * boostBar;
    const veEff = volumetricEfficiency(m.ve, Math.max(rpm, 50), TManK);
    const a = (u * m.throttleA0) / (veEff * Math.max(rpm, 50));
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 20; i++) {
      const mid = 0.5 * (lo + hi);
      if (a * throttlePsi(mid) > mid) lo = mid;
      else hi = mid;
    }
    op.pManKpa = pUp * 0.5 * (lo + hi);
    op.relLoad = clamp((op.pManKpa / pUp) * 0.9, 0, 1);
  }
}

export class EngineSimulator {
  private s!: EngineState;
  private x!: Internal;
  private m!: Model;
  private tracker: LimitTracker = createLimitTracker();
  private op: OpPoint = newOpPoint();
  private idleU0 = 0.1;
  private lastOut: CycleOut | null = null;
  private stallWarn: Warning = { code: "stall", severity: "warning", message: "Motor abgewürgt" };

  /** Engine condition 0 … 1 (issue #191): survives setConfig/reset, the career sets it once per drive. */
  private condition = 1;

  constructor(public config: EngineConfig) {
    this.init();
  }

  /** Condition of the engine 0 … 1 (1 = new, issue #191, condition.ts): worn rings cost indicated work. */
  setCondition(c: number) {
    this.condition = Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 1;
  }

  /**
   * Replaces the configuration and resets the engine. Configs are treated as immutable: derived model data is
   * cached per config object, so pass a new object (e.g. structuredClone) instead of mutating the old one.
   */
  setConfig(cfg: EngineConfig) {
    this.config = cfg;
    this.init();
  }

  /** Vehicle back to standstill (chassis dyno), engine state untouched. */
  /**
   * Crank speed imposed from outside (hybrid P2 / mild with the clutch closed, issue #157): the crank turns with the
   * gearbox input shaft, whose speed the wheels set (docs/research/hybrid.md §2.1).
   */
  syncRpm(rpm: number) {
    if (Number.isFinite(rpm) && rpm >= 0) this.x.rpm = rpm;
  }

  resetVehicle() {
    Object.assign(this.x, { vSpeed: 0, vWheel: 0, spin: false, locked: false, tyreF: 0, aLong: 0, vBrk: 0, absF: 0, absRelease: false, absT: 9 });
  }

  reset() {
    this.tracker = createLimitTracker();
    const amb = 20;
    this.x = {
      rpm: 0, crank: 0, pManKpa: 101.325, turbo: { shaftRpm: 0, boostBar: 0 },
      thermal: { coolantC: amb, oilC: amb, egtC: amb }, knockRetard: 0, idleI: this.idleU0, dynoI: 0,
      running: false, armed: false, stallT: 0, stalled: false, limiterCut: false, relLoad: 0, load: 0, boostCut: 0,
      initialised: false, wear: 0, destroyed: false, vSpeed: 0, catC: amb, coldCat: false, runT: 0, catHeat: false, idleAdd: 0, vWheel: 0, spin: false, locked: false, tyreF: 0, aLong: 0,
      vBrk: 0, absF: 0, absRef: 0, absRelease: false, absT: 9, absCycles: 0, grip: 1,
    };
    this.lastOut = null;
    this.s = {
      t: 0, running: false, destroyed: false, rpm: 0, crankAngleDeg: 0, torqueNm: 0, powerKw: 0, imepBar: 0, bmepBar: 0,
      fmepBar: 0, load: 0, manifoldAbsKpa: 101.325, boostBar: 0, turboRpm: 0, airMassFlowKgS: 0, fuelMassFlowGS: 0,
      fuelFlowLh: 0, bsfcGkWh: Number.NaN, efficiency: 0, lambda: this.config.fuel === "diesel" ? 99 : 1, egtC: amb,
      coolantC: amb, oilC: amb, oilPressureBar: 0, peakPressureBar: 0, meanPistonSpeedMs: 0, knock: 0, smoke: 0, wear: 0,
      warnings: [], damage: [], starterEngaged: false, afterfire: 0, torqueLimited: false,
    };
  }

  get state(): EngineState {
    return this.s;
  }

  private init() {
    this.m = getModel(this.config);
    fullLoadAt(this.m, this.config.idleRpm); // fill the full-load table once
    this.idleU0 = idleFeedForward(this.m);
    this.reset();
  }

  step(dtIn: number, input: SimInputs): EngineState {
    const dt = clamp(fin(dtIn, 0), 0, MAX_DT);
    const cfg = this.config;
    const m = this.m;
    const x = this.x;
    const ambientC = fin(input.ambientC, 20);
    const ambientKpa = clamp(fin(input.ambientKpa, 101.325), 30, 120);
    if (!x.initialised) {
      // lead decision: temperatures start at the ambient of the first step after reset();
      // "warm start" (Arthur's wish): engine at operating temperature, exhaust manifold still warm
      x.thermal = input.startWarm
        ? { coolantC: Math.max(ambientC, isAirCooled(cfg) ? 140 : cfg.cooling.thermostatOpenC), oilC: Math.max(ambientC, 90), egtC: Math.max(ambientC, 150) }
        : { coolantC: ambientC, oilC: ambientC, egtC: ambientC };
      x.pManKpa = ambientKpa;
      x.catC = x.thermal.egtC;
      // cold start (issue #135): the catalyst warms with its own thermal mass; a warm start keeps the issue #16 path
      x.coldCat = !input.startWarm;
      x.initialised = true;
    }
    const s: EngineState = { ...this.s, warnings: this.s.warnings, damage: this.s.damage };
    if (dt <= 0) return (this.s = s);
    const pedal = clamp(fin(input.pedal, 0), 0, 1);
    const starter = !!input.starter && !x.destroyed;
    const ignition = !!input.ignition && !x.destroyed;
    if (!ignition) {
      x.armed = false;
      x.running = false;
      x.stalled = false;
    }
    if (starter && ignition) {
      x.armed = true;
      x.stalled = false;
    }
    const op = this.op;
    op.ambientKpa = ambientKpa;
    op.TambK = ambientC + 273.15;
    // air cooling (#25): the state holds the head temperature, which runs ≈ 90 K above a coolant jacket; the
    // combustion model (warm-up enrichment, knock) expects a coolant-equivalent temperature [S]
    op.coolantC = isAirCooled(cfg) ? Math.max(Math.min(x.thermal.coolantC, ambientC), x.thermal.coolantC - 90) : x.thermal.coolantC;
    op.oilC = x.thermal.oilC;
    op.boostBar = x.turbo.boostBar;
    const TManK = manifoldTempK(m, x.turbo.boostBar, ambientC);
    op.TManK = TManK;
    // knock control boost cut (petrol.md §3.6) acts on the wastegate: follows with τ ≈ 0.3 s
    x.boostCut += (knockBoostCutBar(m, x.knockRetard) - x.boostCut) * (1 - Math.exp(-dt / 0.3));
    const pUpKpa = chokeLimitedUpKpa(m, ambientKpa - 2 + 100 * Math.max(0, x.turbo.boostBar - x.boostCut), x.rpm, TManK, ambientKpa);
    const Vl = m.Vh * 1000;
    const T0 = 80 + 60 * Vl; // starter torque at standstill (diesel.md §3.11)
    const idle = cfg.idleRpm;
    // --- cold-start strategy (issue #135, petrol.md "Nachtrag: Kaltstart" §K2/§K4): catalyst heating is decided
    // once when the engine starts (cold coolant, catalyst below light-off) and ends after ≥ 20 s once the catalyst
    // model reaches light-off (at the latest after 60 s); the cold fast idle follows the coolant temperature.
    // Air-cooled engines (#25): the head sensor reads the head, not a coolant jacket; cold both are at ambient, warm
    // the head runs ≈ 120 … 150 °C. Mapped linearly so that 20 °C ≙ 20 °C and a head ≥ 120 °C ≙ ≥ 70 °C (fully warm,
    // no fast idle left, review PR #137).
    const coolIdleC = isAirCooled(cfg) ? 20 + (x.thermal.coolantC - 20) * 0.5 : x.thermal.coolantC;
    if (!x.running) {
      x.runT = 0;
      x.catHeat = hasCatHeating(cfg) && coolIdleC < COLD_START_COOLANT_C && x.catC < lightOffC(cfg);
    } else {
      x.runT += dt;
      if (x.catHeat && x.runT >= CAT_HEAT_MIN_S && (x.catC >= lightOffC(cfg) || x.runT >= CAT_HEAT_MAX_S)) x.catHeat = false;
    }
    const fastAdd = fastIdleAddRpm(cfg, coolIdleC);
    const idleAddTarget = Math.max(fastAdd, x.catHeat ? catHeatIdleRpm(cfg) - idle : 0);
    // the ECU ramps the idle target (no step when a phase ends); before the start it applies at once (start flare)
    x.idleAdd = x.running ? x.idleAdd + (idleAddTarget - x.idleAdd) * (1 - Math.exp(-dt / IDLE_RAMP_S)) : idleAddTarget;
    const idleT = idle + x.idleAdd;
    // petrol: catalyst-heating spark retard, fades out with the pedal (driver torque demand)
    const catRetard = x.catHeat && m.p && x.running ? CAT_HEAT_RETARD_DEG * clamp(1 - pedal / 0.5, 0, 1) : 0;
    const peakBrake = 5 * fullLoadAt(m, cfg.revLimitRpm * 0.6).torque + 200;
    const kpDyno = m.J * 0.105 * 30; // Nm/rpm, ≈ 30 rad/s bandwidth
    const kiDyno = kpDyno * 8;
    const nSub = Math.max(1, Math.round(dt / H));
    const h = dt / nSub;
    let out: CycleOut | null = this.lastOut;
    let brake = 0;
    let tOutSum = 0;
    // the idle controller makes up the worn engine's loss off the pedal (closed-loop idle speed, Bosch Gasoline
    // Engine Management) [S]; shortcut: faded in over the first 30 % pedal, upgrade if idle control models the leak
    const lossShare = input.damage === "off" ? 0 : compressionLoss(this.condition) * clamp(fin(input.pedal, 0) / 0.3, 0, 1);
    const nmPerBar = (displacementLiters(cfg) * 1e-3 * 1e5) / (4 * Math.PI);
    let fuelSum = 0;
    let airSum = 0;
    let anyFire = false;
    let fuelCycSum = 0;
    let afterfireSum = 0;
    let afFuelSum = 0;
    let limitedAny = false;
    let ebAny = false;
    const pops = m.p && cfg.exhaust.overrunPops && cfg.exhaust.overrunPops !== "off" ? POPS[cfg.exhaust.overrunPops] : null;
    // launch control armed (issue #38, contract #101): secondary limiter; petrol turbo engines with an ECU (not a
    // carburettor) retard the spark so the exhaust carries the energy into the turbine (pre-spool), vehicle.md §9
    const vLaunch = input.dynoMode === "vehicle" ? fin(input.vehicle?.launchLimitRpm ?? 0, 0) : 0;
    const launchRpm = vLaunch > idle ? vLaunch : 0;
    const launchRetard = launchRpm > 0 && m.p && m.exhaustDriven && m.p.fs.mixture !== "carburettor" ? LAUNCH_RETARD_DEG : 0;
    for (let i = 0; i < nSub; i++) {
      const rpm = x.rpm;
      // --- combustion permission
      let combust = ignition && x.armed && !x.stalled;
      if (combust && m.d) combust = dieselFires(m.d, rpm, TManK, x.thermal.coolantC);
      if (combust && m.p) combust = rpm > 80;
      // --- rev limiter: petrol hard cut with hysteresis (stutter), diesel governor ramp + hard cut safeguard.
      // Launch control (issue #38): secondary limiter at the launch speed, same cut logic (Haltech, "How Launch
      // Control Works": the launch rev limit cuts fuel and/or ignition, docs/research/vehicle.md §9)
      const lim = launchRpm > 0 ? Math.min(cfg.revLimitRpm, launchRpm) : cfg.revLimitRpm;
      if (m.fuel === "petrol") {
        if (rpm > lim) x.limiterCut = true;
        else if (rpm < lim - 150) x.limiterCut = false;
      } else {
        if (rpm > lim + 150) x.limiterCut = true;
        else if (rpm < lim) x.limiterCut = false;
      }
      // overrun fuel cut (petrol.md §3.4), diesel: zero quantity anyway at zero pedal above idle
      const overrun = pedal < 0.01 && rpm > idleT + 300 && x.running;
      // --- idle governor (PI, diesel.md §3.11), acts as a minimum command
      const e = (idleT - rpm) / idle;
      // all-speed governor: may command the full quantity to avoid stalling (diesel); petrol idle valve ≤ 30 %
      const uMaxIdle = m.fuel === "diesel" ? 1 : 0.3;
      // gains relative to the idle feed-forward; diesel with an extra absolute anti-stall share [S]
      const kp = m.fuel === "diesel" ? 4 * this.idleU0 + 1.5 : 4 * this.idleU0;
      const ki = m.fuel === "diesel" ? 3 * this.idleU0 + 1.0 : 3 * this.idleU0;
      if (combust) x.idleI = clamp(x.idleI + ki * e * h, 0, uMaxIdle);
      const uIdle = clamp(x.idleI + kp * e, 0, uMaxIdle);
      op.rpm = rpm;
      // petrol idle torque reserve (review #17 B3) [S]: the ECU idles ≈ 15 °CA retarded from MBT so that
      // spark advance can catch load steps instantly; fades out over 300 rpm above idle / with pedal.
      const reserve = m.p && x.running ? 15 * clamp(1 - pedal / 0.05, 0, 1) * clamp(1 - (rpm - idleT) / 300, 0, 1) : 0;
      // catalyst heating (issue #135, §K2) replaces the idle reserve by a much later spark
      op.knockRetardDeg = x.knockRetard + Math.max(reserve, catRetard) + launchRetard;
      op.combust = combust;
      op.fuelCut = x.limiterCut || (overrun && m.fuel === "petrol") || input.fuelEmpty === true;
      // pops & bangs (issue #16): in overrun (pedal 0, rpm > idle + 500) a little fuel with very late spark instead
      // of the full fuel cut; never on the rev limiter and only with a running, firing engine
      // an empty tank has no pop fuel either
      const popW = pops && overrun && !x.limiterCut && combust && input.fuelEmpty !== true ? clamp((rpm - idleT - 500) / 500, 0, 1) : 0;
      op.afterfireFuel = pops ? pops.fuel * popW : 0;
      afterfireSum += pops ? pops.intensity * popW : 0;
      // ECU torque limit (issue #18): quantity cap (diesel) / manifold pressure cap (petrol) from the steady table
      const caps = torqueLimitCaps(m, rpm);
      op.fuelCapKg = caps.fuelKg;
      op.loadPrev = x.load;
      op.cranking = starter;
      // diesel.md §3.1 EGR, part load only. Load taken from the fuel command (the ECU closes the valve as soon as
      // the driver asks for torque); shape (1 − load)³ instead of (1 − load) [S, PR] so that λ stays > 2.5 at 25 % load.
      const uCmd = Math.max(pedal * (2 - pedal), uIdle);
      op.egrRate = m.d && cfg.exhaust.egr && rpm < 3000 && x.running ? 0.35 * (1 - Math.min(1, Math.max(x.load, uCmd))) ** 3 * clamp(x.thermal.coolantC / 60, 0, 1) : 0;
      if (m.fuel === "diesel") {
        op.pManKpa = pUpKpa;
        x.pManKpa = pUpKpa;
        // progressive pedal map (pedal → torque request, typical diesel ECU) [S]: 50 % pedal = 75 % quantity
        op.fuelCmd = Math.max(pedal * (2 - pedal), uIdle);
        op.relLoad = op.fuelCmd;
      } else {
        // throttle (petrol.md §3.3): φ = φidle + (1 − φidle)·pedal^1.8, manifold filling, semi-implicit
        const phi = Math.max(uIdle + (1 - uIdle) * Math.pow(pedal, 1.8), pops ? pops.throttle * this.idleU0 * popW : 0);
        const veEff = volumetricEfficiency(m.ve, Math.max(rpm, 30), TManK);
        const k = (R_AIR * TManK) / m.VMan / 1000; // kPa per kg
        const cTh = (phi * m.throttleA0 * m.Vh) / (120 * R_AIR * TManK); // kg/(s·kPa) · ψ
        const cEng = (veEff * m.Vh * Math.max(rpm, 0)) / 120 / (R_AIR * TManK) * 1000; // kg/s per kPa
        // Filling/emptying of the manifold (petrol.md §3.3 mass balance) solved as first-order relaxation to the
        // throttle/engine flow equilibrium with the linearised time constant VMan/(R·T·(c_eng + c_throttle)).
        // Unconditionally stable (explicit Euler oscillated with ITB plenums at high rpm, review of #17).
        let pSteady = pUpKpa * (cEng > 0 ? steadyManifoldRatio((cTh * 1000) / cEng, 1) : 1);
        // ECU torque limit (issue #18): throttle / wastegate hold the manifold pressure at the cap
        if (pSteady > caps.pManKpa) {
          pSteady = caps.pManKpa;
          limitedAny = true;
        }
        const tau = 1 / (k * (cEng + cTh * 1000));
        x.pManKpa += (pSteady - x.pManKpa) * (1 - Math.exp(-h / tau));
        x.pManKpa = clamp(x.pManKpa, 5, pUpKpa + 5);
        op.pManKpa = x.pManKpa;
        op.relLoad = x.relLoad;
      }
      out = evaluateCycle(m, op);
      if (m.d && out.mFuelCyc >= op.fuelCapKg * 0.999) limitedAny = true;
      if (op.afterfireFuel > 0) afFuelSum += out.mFuelCyc;
      // --- knock control (petrol.md §3.6): fast retard 30 °/s, slow advance 1 °/s
      if (m.p) {
        const need = out.mFuelCyc > 0 ? clamp(-out.knockMargin / 0.8, 0, m.p.maxRetard) : x.knockRetard;
        x.knockRetard = need > x.knockRetard ? Math.min(need, x.knockRetard + 30 * h) : Math.max(need, x.knockRetard - 1 * h);
        const full = fullLoadAt(m, rpm).air;
        x.relLoad = clamp(out.mAirCyc / full, 0, 1.2);
      }
      // --- engine brake (issue #31, commercial.md §3): extra overrun braking torque, needs the key on (pneumatic flap / valve actuator)
      // only with a gear engaged, the clutch closed and no shift running (review PR #82): not on the free-revving
      // bench, not in neutral, not during an AMT shift
      const vc = input.dynoMode === "vehicle" ? input.vehicle : undefined;
      const ebCoupled = !!vc && vc.totalRatio > 0 && vc.clutch > 0.3 && !vc.shifting;
      const tEb = ignition && ebCoupled ? engineBrakeTorqueNm(cfg, rpm, pedal) : 0;
      if (tEb > 0) ebAny = true;
      // worn engine (issue #191, vehicle.md §14.1): blow-by takes a share of the indicated work, 4-stroke
      // T_i = p_mi·V_d/(4π); the realism level "off" ignores the condition
      const tWorn = lossShare > 0 ? lossShare * Math.max(0, out.imepBar) * nmPerBar : 0;
      const tEng = out.torqueNm - tEb - tWorn;
      // --- torques on the crank (diesel.md §3.11: J·dω/dt = T − T_brake − T_starter,loss)
      const tStarter = starter ? T0 * Math.max(0, 1 - rpm / 400) : 0;
      if (input.dynoMode === "hold-rpm") {
        const err = rpm - fin(input.dynoTargetRpm, 2000);
        x.dynoI = clamp(x.dynoI + kiDyno * err * h, 0, peakBrake);
        brake = clamp(kpDyno * err + x.dynoI, 0, peakBrake);
      } else if (input.dynoMode === "torque") {
        x.dynoI = 0;
        // eddy-current brake: no torque at standstill
        brake = Math.max(0, fin(input.dynoBrakeTorqueNm, 0)) * clamp(rpm / 300, 0, 1);
      } else {
        x.dynoI = 0;
        brake = 0;
      }
      // cranking a dead engine: the driver holds the clutch pedal down (the drivetrain sees the starter one frame late)
      const coupling = input.dynoMode === "vehicle" ? input.vehicle : undefined;
      const veh = coupling && starter && !x.running && coupling.clutch > 0 ? { ...coupling, clutch: 0 } : coupling;
      let tLim = 1;
      if (veh) {
        // ASR ignition retard (issue #23): petrol engines lose torque within one firing when the spark is retarded
        // (≈ 3–4 %/°CA, up to ≈ 60 % with 15–20 °CA retard; Bosch, Gasoline Engine Management, "torque-based ECU") [S]
        const cut = m.p && tEng > 0 ? clamp(fin(veh.torqueCut ?? 0, 0), 0, 0.7) : 0;
        // brake-torque protection (issue #104/#119): the ECU caps the positive engine torque on request of the TCU
        const lim = fin(veh.torqueLimitNm ?? Infinity, Infinity);
        tLim = tEng > lim ? Math.max(0, lim) / tEng : 1;
        stepVehicle(x, veh, tEng * tLim * (1 - cut) + tStarter, m.J, h);
      } else {
        const net = tEng + tStarter - brake;
        let omega = x.rpm / RPM_PER_RADS + (net / m.J) * h;
        if (omega < 0) omega = 0;
        x.rpm = omega * RPM_PER_RADS;
      }
      x.crank = (x.crank + x.rpm * 6 * h) % 720;
      tOutSum += tEng * tLim;
      // the torque request cuts the injected fuel about in proportion (torque-based engine management) [S]
      fuelSum += out.fuelMassFlowGS * tLim;
      airSum += out.airMassFlowKgS;
      if (out.mFuelCyc > 0) anyFire = true;
      fuelCycSum += out.mFuelCyc;
      // --- running / stall (diesel.md §3.11: rpm < 0.5·idle without starter → stall)
      if (combust && out.mFuelCyc > 0 && x.rpm > 0.6 * idle) x.running = true;
      if (x.running && !starter && x.rpm < 0.5 * idle) {
        x.stallT += h;
        if (x.stallT > 0.2) {
          x.running = false;
          x.stalled = ignition;
          x.armed = false;
        }
      } else x.stallT = 0;
    }
    this.lastOut = out;
    if (!out) return (this.s = s);
    const rpm = x.rpm;
    const torque = tOutSum / nSub;
    // diesel heating mode (issue #135, diesel.md "Nachtrag: Kaltstart-Heizmodus" §K5): post-injection adds fuel
    // that burns late without work; it heats the exhaust ahead of the oxidation catalyst
    const postGs = x.catHeat && m.d && x.running ? POST_INJ_SHARE * (fuelSum / nSub) : 0;
    const fuelGs = fuelSum / nSub + postGs;
    // --- turbo (PR #12 stepTurbo): pedal demand; idle governor fuel does not demand boost
    // Boost request from the actual load, not the pedal (review #17 B2): diesel from the injected quantity
    // relative to the (ungoverned) full-load quantity, petrol from the torque load (×1.1 so full load demands
    // the full target), capped by the pedal. Free revving without brake (torque ≈ 0 at the limiter) builds
    // almost no boost; under load the turbo still lags physically.
    let boostReq = 0;
    if (x.running) {
      boostReq = m.fuel === "diesel"
        ? clamp(fuelCycSum / nSub / Math.max(1e-9, out.mFuelMax), 0, 1)
        : Math.min(pedal, clamp(1.1 * x.load, 0, 1));
      // launch control: the ECU closes the wastegate with the pedal (boost is built against the launch limiter)
      if (launchRpm > 0) boostReq = Math.max(boostReq, pedal);
      // ECU torque limit (issue #18): the boost target follows the manifold pressure cap (+3 % throttle reserve)
      const capP = torqueLimitCaps(m, rpm).pManKpa;
      if (m.p && m.exhaustDriven && Number.isFinite(capP) && cfg.induction.boostTargetBar > 0) {
        boostReq = Math.min(boostReq, clamp((capP * 1.03 - ambientKpa + 2) / 100 / cfg.induction.boostTargetBar, 0, 1));
      }
    }
    x.turbo = stepTurbo(x.turbo, cfg, dt, out.exhaustMassFlowKgS, x.thermal.egtC, boostReq, rpm, ambientKpa);
    if (!Number.isFinite(x.turbo.boostBar) || !Number.isFinite(x.turbo.shaftRpm)) x.turbo = { shaftRpm: 0, boostBar: 0 };
    // --- thermal (PR #12 stepThermal)
    x.thermal = stepThermal(x.thermal, cfg, dt, out.heatToCoolantKw, out.egtC, rpm, ambientC, input.dynoMode === "vehicle" ? x.vSpeed : 0);
    if (!Number.isFinite(x.thermal.coolantC + x.thermal.oilC + x.thermal.egtC)) x.thermal = { coolantC: ambientC, oilC: ambientC, egtC: ambientC };
    // --- catalyst temperature (issue #16) [S]: substrate follows the exhaust gas with τ ≈ 6 s; afterfire fuel that
    // did not burn in the manifold (≈ 15 %, cycle.ts) oxidises in the catalyst: ΔT = 0.15·ṁF·Hu/(ṁ·cp)
    const afterfire = afterfireSum / nSub;
    let catOver = false;
    if (cfg.exhaust.catalyst) {
      const afFuel = (afFuelSum / nSub) * (rpm / 120);
      const exo = afFuel > 0 && out.exhaustMassFlowKgS > 1e-6 ? (0.15 * afFuel * out.fuelLhv) / (out.exhaustMassFlowKgS * 1200) : 0;
      // cold start (issue #135, §K3): substrate τ = C_cat/(ṁ·c_p), post-injection heat (diesel) and conversion heat
      const gasC = x.thermal.egtC;
      const post = postGs > 0 ? postInjectionDeltaC(postGs, out.fuelLhv, out.exhaustMassFlowKgS) : 0;
      // conversion heat once lit (§K3); only on the cold-start path so the warm path (issue #16) stays as it was
      const conv = x.coldCat && x.running ? conversionHeatC(cfg, x.catC) : 0;
      const tauCat = x.coldCat ? catTauS(cfg, out.exhaustMassFlowKgS) : 6;
      x.catC += (gasC + post + conv + exo - x.catC) * (1 - Math.exp(-dt / tauCat));
      catOver = x.catC > CAT_OVERHEAT_C;
    } else x.catC = x.thermal.egtC;
    const full = fullLoadAt(m, Math.max(rpm, 300)).torque;
    x.load = clamp(torque / Math.max(1, full), 0, 1);
    const powerKw = (torque * rpm * Math.PI) / 30 / 1000;
    s.t = this.s.t + dt;
    s.rpm = rpm;
    s.crankAngleDeg = x.crank;
    s.running = x.running;
    s.starterEngaged = starter;
    s.vehicleSpeedMs = input.dynoMode === "vehicle" ? x.vSpeed : 0;
    if (input.dynoMode === "vehicle" && input.vehicle?.grip !== undefined) {
      s.wheelSpeedMs = x.vWheel;
      s.wheelSlip = (Math.abs(x.vWheel) - Math.abs(x.vSpeed)) / Math.max(1, Math.abs(x.vSpeed)); // #126: on the magnitude, also in reverse
      s.wheelSpin = x.spin;
      s.wheelsLocked = x.locked;
      s.tyreForceN = x.tyreF;
      s.accelMs2 = x.aLong;
      s.brakeSlip = slipRatio(Math.abs(x.vBrk), Math.abs(x.vSpeed));
      s.absActive = x.absT < 0.3;
      s.absCycles = x.absCycles;
      const demand = clamp(input.vehicle.brake ?? 0, 0, 1) * BRAKE_MAX_G * input.vehicle.vehicle.massKg * G;
      s.absPressure = demand > 1 ? clamp(x.absF / demand, 0, 1) : 0;
      s.roadGrip = x.grip;
    }
    s.torqueNm = torque;
    s.powerKw = powerKw;
    s.imepBar = out.imepBar;
    s.fmepBar = out.fmepBar + out.pmepBar;
    s.bmepBar = out.bmepBar;
    s.load = x.load;
    s.manifoldAbsKpa = x.pManKpa;
    s.boostBar = x.turbo.boostBar;
    s.turboRpm = x.turbo.shaftRpm;
    s.airMassFlowKgS = airSum / nSub;
    s.fuelMassFlowGS = fuelGs;
    s.fuelFlowLh = (fuelGs * 3.6) / out.fuelDensity;
    s.bsfcGkWh = powerKw > 0.5 ? (fuelGs * 3600) / powerKw : Number.NaN;
    s.efficiency = powerKw > 0.5 && fuelGs > 0 ? (powerKw * 1000) / ((fuelGs / 1000) * out.fuelLhv) : 0;
    s.lambda = anyFire ? clamp(out.lambda, 0.3, 99) : 99;
    s.egtC = x.thermal.egtC;
    // charge-air temperature in the manifold (#105): compressor + intercooler + manifold heating, cycle.ts manifoldTempK
    s.intakeAirC = TManK - 273.15;
    s.coolantC = x.thermal.coolantC;
    s.oilC = x.thermal.oilC;
    s.oilPressureBar = oilPressureBar(cfg, rpm, x.thermal.oilC);
    s.peakPressureBar = out.peakPressureBar;
    s.meanPistonSpeedMs = meanPistonSpeed(cfg.block.strokeMm, rpm);
    s.knock = m.fuel === "petrol" ? out.knock : 0;
    s.smoke = m.fuel === "diesel" ? out.smoke : 0;
    s.afterfire = x.running ? clamp(afterfire, 0, 1) : 0;
    s.catalystC = cfg.exhaust.catalyst ? x.catC : undefined;
    s.coldStart = !x.running ? undefined : x.catHeat ? "cat-heating" : x.idleAdd > 25 ? "fast-idle" : undefined;
    s.torqueLimited = limitedAny && pedal > 0.5;
    s.engineBrakeActive = ebAny;
    // --- limits (PR #12 evaluateLimits): warnings, wear, fatal damage
    const lim = evaluateLimits(cfg, s, this.tracker);
    // overheated catalyst ages the exhaust aftertreatment (issue #16) [S]: counted into the wear figure
    // realism level (issue #66): "off" counts no wear, "lenient" keeps wear just below the wear-out limit
    const dmg = input.damage ?? "real";
    if (dmg !== "off") x.wear = clamp(x.wear + (lim.wearRatePerS + (catOver ? 2e-4 : 0)) * dt, 0, dmg === "lenient" ? LENIENT_WEAR_MAX : 1);
    s.wear = x.wear;
    let warns = x.stalled && rpm < 0.5 * idle ? [...lim.warnings, this.stallWarn] : lim.warnings;
    if (catOver) warns = [...warns, { code: "catalyst-overheat", severity: "warning", message: `Kat überhitzt (${Math.round(x.catC)} °C): Nachbrennen im Katalysator` }];
    // lenient: the fatal event becomes a critical warning, the engine keeps running
    if (lim.fatal && dmg === "lenient") warns = [...warns, { code: lim.fatal.code, severity: "critical", message: `Im Modus „Realistisch“ wäre der Motor jetzt kaputt: ${lim.fatal.message}` }];
    s.warnings = warns;
    if (lim.fatal && dmg === "real" && !x.destroyed) {
      x.destroyed = true;
      x.running = false;
      x.armed = false;
      s.damage = [...this.s.damage, lim.fatal];
    }
    s.destroyed = x.destroyed;
    if (x.destroyed) s.running = false;
    this.s = s;
    return s;
  }
}

/** Wear cap of the realism level "lenient" (issue #66): below 1, so limits.ts never reports wear-out. */
const LENIENT_WEAR_MAX = 0.99;

const G = 9.81;
const RHO_AIR = 1.2;

/** Road load at the wheel in N (rolling + aerodynamic), opposing motion. Vehicle at rest: no force. */
export function roadLoadN(v: VehicleCoupling["vehicle"], speedMs: number, rho = RHO_AIR, cosGrade = 1): number {
  if (speedMs <= 0) return 0;
  return v.rollingResistance * v.massKg * G * cosGrade + 0.5 * rho * v.dragCoefficient * v.frontalAreaM2 * speedMs * speedMs;
}

/**
 * Road gradient (issue #23): slope angle θ = atan(p/100); downhill force F = m·g·sin θ (+ = against an uphill
 * drive), normal force m·g·cos θ (Mitschke/Wallentowitz, Dynamik der Kraftfahrzeuge, "Steigungswiderstand") [S].
 */
function gradeOf(c: VehicleCoupling): { sin: number; cos: number } {
  const p = clamp(fin(c.gradePct ?? 0, 0), -40, 40);
  if (p === 0) return { sin: 0, cos: 1 };
  const th = Math.atan(p / 100);
  return { sin: Math.sin(th), cos: Math.cos(th) };
}

/** Rotating inertia of all four braked wheels, kg·m² (4 × ≈ 1.0, see WHEEL_INERTIA) [S]. */
const BRAKED_INERTIA = 4;
/**
 * ABS hydraulic unit (issue #23) [S]: Bosch ABS control cycle (Bosch, Kraftfahrtechnisches Taschenbuch, "ABS
 * Regelzyklus"; Burckhardt, Fahrwerktechnik: Radschlupf-Regelsysteme): pressure release when the wheel slip passes
 * the μ peak (here PEAK_SLIP + 5 %), re-apply once the wheel has re-accelerated (slip back to half the peak slip).
 * Release is fast (outlet valve to the low-pressure accumulator, ≈ 50 ms full → 0); re-apply in a steep first step
 * to ≈ 90 % of the last lock pressure, then a slow pulsed ramp (inlet valve) that finds the peak again; relative to the pressure at the last release, so the cycle rate is μ-independent and lands
 * at ≈ 8–15 Hz like real systems. Below ≈ 7 km/h ABS is passive (wheels may lock just before standstill).
 */
const ABS_MIN_SPEED_MS = 2;
const ABS_RELEASE_SLIP = -(PEAK_SLIP + 0.04);
const ABS_REAPPLY_SLIP = -0.7 * PEAK_SLIP;
const ABS_RELEASE_RATE = 20;
const ABS_BUILD_RATE = 2;
const ABS_STEP_RATE = 25;
/** Rotating inertia of one wheel incl. tyre, brake disc and half shaft, kg·m² (17–18" car wheel ≈ 0.8–1.2) [S]. */
const WHEEL_INERTIA = 1.0;
/** Driven-wheel slip below which the wheels count as "gripping" for the flags (beyond the μ peak) [S]. */
const SPIN_SLIP = 0.2;
const LOCK_SLIP = -0.3;

/**
 * One sub-step of engine + vehicle (dynoMode "vehicle"). Longitudinal dynamics: m·dv/dt = F_tyre − F_roll − F_aero
 * − F_brake (no gradient).
 *
 * Without tyre data (c.grip unset) the driven wheels roll without slip (tiedStep, the pre-#22 model).
 * With c.grip (issue #22, review PR #37) the driven wheels are a body of their own (circumferential speed vWheel):
 * the tyre force follows the force–slip curve of tyres.ts (tyreForceFactor: peak μ at ≈ 10 % slip, falling to
 * 0.9·μ when spinning or locked), N from drivenAxleLoadN (load transfer from the last acceleration). The tyre
 * curve is stiff (the wheel side is light), so engine, wheel side and vehicle are integrated with one linearised
 * backward-Euler step (3×3, or 2×2 with the clutch closed) – stable at h = 1 ms, no chatter around zero slip.
 * Clutch: closed and synchronised = engine reflected to the wheel (rigid); otherwise a friction torque
 * cap·tanh(slip/3), linearised in the same implicit step. Engine braking on a low-μ road can drive the slip
 * negative (locked driven wheels). The service brake acts on the vehicle, limited to μ·m·g (above: locked,
 * 0.9·μ·m·g); at standstill it holds the car like before (tiedStep).
 */
export function stepVehicle(x: Internal, cIn: VehicleCoupling, engineTorqueNm: number, J: number, h: number) {
  // issue #126 (vehicle.md §3): the speed is signed (< 0 = backwards). The longitudinal model is the same in both
  // directions, so it runs in a frame whose + axis is the direction of travel (dir). In N the car rolls the way it
  // moves, or from rest downhill. With a gear in (g = gear direction) the frame is the gear's while the drive holds:
  // closed clutch, parking brake / Auto-Hold, or a converter whose creep force plus the brake beats the slope. With
  // the clutch open, or a converter too weak for the slope, gravity rolls the car against the gear (Mitschke/
  // Wallentowitz [B5]); the drive is then decoupled and a converter's stall creep force resists like a slope.
  const g = cIn.reverse ? -1 : 1;
  const geared = cIn.totalRatio > 0;
  const sinG = Math.sin(Math.atan(clamp(fin(cIn.gradePct ?? 0, 0), -40, 40) / 100));
  let c = cIn;
  let tEng = engineTorqueNm;
  let dir: number;
  if (!geared) dir = x.vSpeed < 0 || (x.vSpeed === 0 && sinG > 0) ? -1 : 1;
  else if (cIn.parkingBrake) {
    // held (Auto-Hold / parking brake): slides back only beyond the holding force (heldStep, vehicle.md §7)
    const back = x.vSpeed * g < 0 || (x.vSpeed === 0 && g * cIn.vehicle.massKg * G * sinG > parkedHoldN(x, cIn, Math.sqrt(1 - sinG * sinG)));
    dir = back ? -g : g;
    if (back) c = { ...cIn, totalRatio: 0, converter: undefined };
  }
  else {
    // rolling against the gear the clutch slips at full slip (torque = engagement × capacity), the engine pulls the
    // wheels towards the gear's direction and is loaded by it; a converter adds its stall creep force
    const veh = cIn.vehicle;
    const m = veh.massKg;
    const tClutch = cIn.converter ? 0 : clamp(cIn.clutch, 0, 1) * cIn.clutchCapacityNm;
    const fClutch = Math.min(wheelieLimitN(veh), (tClutch * cIn.totalRatio * clamp(cIn.efficiency, 0.5, 1)) / veh.wheelRadiusM);
    const hold = (cIn.converter ? converterCreepN(x, cIn) : 0) + fClutch;
    const brakeN = clamp(cIn.brake ?? 0, 0, 1) * BRAKE_MAX_G * m * G;
    // at rest a closed clutch keeps the gear's frame (the engine holds or stalls there)
    const back = x.vSpeed * g < 0 || (x.vSpeed === 0 && tClutch <= CLUTCH_COUPLED * cIn.clutchCapacityNm && g * m * G * sinG > hold + brakeN);
    dir = back ? -g : g;
    if (back) {
      c = { ...cIn, totalRatio: 0, converter: undefined, resistN: hold } as FrameCoupling;
      tEng -= tClutch;
    }
  }
  if (dir > 0) return stepFrame(x, c, tEng, J, h);
  // shortcut: the load transfer in the mirrored frame goes to the wrong axle (reverse speeds are low), exact per-axle load when reversing hard matters
  const flip = () => {
    x.vSpeed = -x.vSpeed;
    x.vWheel = -x.vWheel;
    x.vBrk = -x.vBrk;
    x.aLong = -x.aLong;
    x.tyreF = -x.tyreF;
  };
  flip();
  stepFrame(x, { ...c, gradePct: -fin(c.gradePct ?? 0, 0) }, tEng, J, h);
  flip();
}

/** Clutch engagement from which a gear holds the car in the gear's direction (issue #126). */
const CLUTCH_COUPLED = 0.02;
/** Frame-internal coupling (issue #126): resistN = a force against the direction of travel that acts like a slope. */
type FrameCoupling = VehicleCoupling & { resistN?: number };
/** Slope force plus FrameCoupling.resistN, N (+ = against the frame's direction). */
function gradeForceN(c: VehicleCoupling, m: number, sin: number): number {
  return m * G * sin + ((c as FrameCoupling).resistN ?? 0);
}

/**
 * Drive force of a converter at stall (turbine at rest) with the engine at its current speed, N at the wheel
 * (issue #126, converter.ts, vehicle.md §4): the creep force that holds the car on a slope in D or R.
 */
function converterCreepN(x: Internal, c: VehicleCoupling): number {
  const veh = c.vehicle;
  const wEng = x.rpm / RPM_PER_RADS;
  const t = converterTorques(c.converter!, x.rpm, 0);
  const tIn = t.turbineNm + clamp(c.clutch, 0, 1) * c.clutchCapacityNm * Math.tanh(wEng / 3);
  return Math.max(0, Math.min(wheelieLimitN(veh), (tIn * c.totalRatio * clamp(c.efficiency, 0.5, 1)) / veh.wheelRadiusM));
}

function stepFrame(x: Internal, cIn: VehicleCoupling, engineTorqueNm: number, J: number, h: number) {
  let c = cIn;
  if (c.parkingBrake) {
    // issue #91 review: the wheels lock only at standstill. Still rolling, the hold brakes like a firm service brake –
    // the driver's pedal, or at least HOLD_ROLL_G, never above 0.8·μ (no wheel lock, no jolt) – until v = 0.
    // below HOLD_STOP_MS the car counts as stopped (the slip-based tyre force vanishes at crawling speed on a slope,
    // the car would creep on forever at a few mm/s); the static hold takes over, ≤ 2 m/s² over one 60 Hz frame
    if (x.vSpeed > HOLD_STOP_MS) c = { ...c, parkingBrake: false, brake: rollingHoldBrake(c) };
    else {
      heldStep(x, c, engineTorqueNm, J, h, c.grip !== undefined && Number.isFinite(c.grip) && c.vehicle.driveLayout !== undefined ? Math.max(0.01, c.grip) : undefined);
      return;
    }
  }
  const veh = c.vehicle;
  const pedalB = clamp(c.brake ?? 0, 0, 1);
  const atRest = x.vSpeed <= 1e-3;
  const traction = c.grip !== undefined && Number.isFinite(c.grip) && veh.driveLayout !== undefined;
  x.absT = Math.min(9, x.absT + h);
  const braked = atRest && pedalB > 0.05 && x.vWheel <= 0.05;
  if (!traction || (braked && !c.converter)) {
    tiedStep(x, c, engineTorqueNm, J, h, traction ? Math.max(0.01, c.grip!) : undefined);
    return;
  }
  // issue #104: converter at standstill – the service brake holds the driven wheels themselves (brake stand / stall
  // test). Clutch gearboxes and electric drives keep the tied model above.
  if (braked && brakeStandStep(x, c, engineTorqueNm, J, h, pedalB)) return;
  const gr = gradeOf(c);
  const mu = Math.max(0.01, c.grip!) * gr.cos;
  x.grip = mu;
  const r = veh.wheelRadiusM;
  const i = c.totalRatio;
  const eta = clamp(c.efficiency, 0.5, 1);
  const m = veh.massKg;
  const lock = clamp(c.clutch, 0, 1);
  const cap = lock * c.clutchCapacityNm;
  const fWheelie = wheelieLimitN(veh);
  const cut = (f: number) => (f > fWheelie ? fWheelie : f);
  // service brake through the braked wheels' tyre force (issue #23: brake slip, ABS)
  const fBrake = atRest ? 0 : stepBrakes(x, c, pedalB, mu, h);
  // issue #104: car (practically) standing, driven wheels spinning against their own service brake (brake stand)
  const fBd = c.converter && x.vSpeed <= HOLD_STOP_MS && x.vWheel > 0 ? drivenBrakeN(c, pedalB) : 0;
  const brakeLocked = fBrake > 0 && x.vSpeed > 0.5 && slipRatio(x.vBrk, x.vSpeed) < LOCK_SLIP;
  const R = roadLoadN(veh, x.vSpeed, airRho(c), gr.cos) + gradeForceN(c, m, gr.sin) + fBrake;
  const N = drivenAxleLoadN(veh, x.aLong);
  const mW = (veh.drivenWheelInertiaKgM2 ?? (veh.driveLayout === "awd" ? 4 : 2) * WHEEL_INERTIA) / (r * r);
  // tyre force and its slope d F / d vWheel (only the rising part is used for the implicit step)
  const v0 = x.vSpeed;
  const w0 = x.vWheel;
  const tyre = (vw: number) => mu * N * tyreForceFactor(slipRatio(vw, v0));
  const Ft0 = tyre(w0);
  const eps = 0.01;
  const kt = Math.max(0, (tyre(w0 + eps) - tyre(w0 - eps)) / (2 * eps));
  const wEng = x.rpm / RPM_PER_RADS;
  const a = i > 0 ? i / r : 0; // gearbox input rad/s per m/s wheel speed
  const rigid = i > 0 && lock > 0.98 && Math.abs(wEng - w0 * a) < 2 && Math.abs(engineTorqueNm) <= cap * 1.2;
  let dv: number;
  let dw: number;
  if (rigid) {
    // engine + driven side as one body: mD·dw = h(Fd − Ft), m·dv = h(Ft − R), Ft ≈ Ft0 + kt(dw − dv)
    const mD = J * a * a + mW;
    const Fd = cut(engineTorqueNm * a * (engineTorqueNm >= 0 ? eta : 1 / eta));
    [dw, dv] = solve2(mD + h * kt, -h * kt, -h * kt, m + h * kt, h * (Fd - fBd - Ft0), h * (Ft0 - R));
    x.vWheel = Math.max(0, w0 + dw);
    x.rpm = x.vWheel * a * RPM_PER_RADS;
  } else if (c.converter && i > 0) {
    // torque converter (issue #14, converter.ts) with the lock-up clutch in parallel: pump torque P(ωe, ωt) loads
    // the engine, turbine torque Q(ωe, ωt) drives the gearbox (ωt = a·vw). Both linearised numerically in the same
    // implicit step: P ≈ P0 + Pe·dωe + Pt·a·dw, Q ≈ Q0 + Qe·dωe + Qt·a·dw.
    const conv = c.converter;
    const lu = (we: number, wt: number) => cap * Math.tanh((we - wt) / 3);
    const pq = (we: number, wt: number): [number, number] => {
      const t = converterTorques(conv, we * RPM_PER_RADS, wt * RPM_PER_RADS);
      const l = lu(we, wt);
      return [t.pumpNm + l, t.turbineNm + l];
    };
    const wt0 = a * w0;
    const e = 0.05;
    const [P0, Q0] = pq(wEng, wt0);
    const [Pe1, Qe1] = pq(wEng + e, wt0);
    const [Pt1, Qt1] = pq(wEng, wt0 + e);
    const Pe = (Pe1 - P0) / e;
    const Qe = (Qe1 - Q0) / e;
    const Pt = (Pt1 - P0) / e;
    const Qt = (Qt1 - Q0) / e;
    const g = a * (Q0 >= 0 ? eta : 1 / eta);
    const Fd0 = cut(g * Q0);
    const A = [
      [J + h * Pe, h * Pt * a, 0],
      [-h * g * Qe, mW - h * g * Qt * a + h * kt, -h * kt],
      [0, -h * kt, m + h * kt],
    ];
    const b = [h * (engineTorqueNm - P0), h * (Fd0 - fBd - Ft0), h * (Ft0 - R)];
    const [de, dW, dV] = solve3(A, b);
    dw = dW;
    dv = dV;
    x.rpm = Math.max(0, wEng + de) * RPM_PER_RADS;
    x.vWheel = Math.max(0, w0 + dw);
  } else {
    // engine | clutch | driven side | tyre | vehicle, clutch torque tc ≈ tc0 + kc·Δrel (rel = ωe − a·vw)
    const rel = wEng - a * w0;
    const tc0 = i > 0 ? cap * Math.tanh(rel / 3) : 0;
    const kc = i > 0 ? (cap / 3) / Math.cosh(rel / 3) ** 2 : 0;
    const g = i > 0 ? (a * (tc0 >= 0 ? eta * Math.max(1, c.torqueRatio ?? 1) : 1 / eta)) : 0; // N per Nm
    const Fd0 = cut(g * tc0);
    // unknowns dωe, dw, dv
    const A = [
      [J + h * kc, -h * kc * a, 0],
      [-h * g * kc, mW + h * g * kc * a + h * kt, -h * kt],
      [0, -h * kt, m + h * kt],
    ];
    const b = [h * (engineTorqueNm - tc0), h * (Fd0 - fBd - Ft0), h * (Ft0 - R)];
    const [de, dW, dV] = solve3(A, b);
    dw = dW;
    dv = dV;
    x.rpm = Math.max(0, wEng + de) * RPM_PER_RADS;
    x.vWheel = Math.max(0, w0 + dw);
  }
  // at rest the vehicle does not roll against the frame's direction (brake / road load are friction; R: stepVehicle)
  x.vSpeed = Math.max(0, v0 + dv);
  const s = slipRatio(x.vWheel, x.vSpeed);
  x.tyreF = tyre(x.vWheel);
  x.spin = s > SPIN_SLIP;
  x.locked = brakeLocked || (x.vSpeed > 1 && s < LOCK_SLIP);
  if (fBrake === 0) x.vBrk = x.vSpeed;
  // acceleration for the load transfer, low-pass 20 ms against single-step spikes
  x.aLong += ((x.vSpeed - v0) / h - x.aLong) * Math.min(1, h / 0.02);
}

function airRho(c: VehicleCoupling): number {
  const r = c.airDensityKgM3;
  return r !== undefined && Number.isFinite(r) ? clamp(r, 0.3, 1.6) : RHO_AIR;
}

/**
 * Braked wheels (issue #23), lumped into one body with all four wheels' inertia and an ideal brake balance (every
 * wheel at the same slip, total normal force m·g·cos θ): BRAKED_INERTIA/r² · dv_B/dt = F_tyre(s_B) − F_brake,
 * F_tyre = −μ·N·tyreForceFactor(s_B) (same force–slip curve as the driven wheels). Implicit in v_B (the curve is
 * stiff), the vehicle speed is taken from the start of the step (it changes ≈ 30× slower). The brake is Coulomb
 * friction: a stopped wheel stays locked while the tyre force is below the brake force. With c.abs the brake force
 * is the modulated pressure of the ABS unit (see ABS_* above). Returns the tyre force on the vehicle (≥ 0, against
 * the motion). Without ABS a full brake locks the wheels: F → SLIDE_FACTOR·μ·N, as in the issue #22 model.
 */
function stepBrakes(x: Internal, c: VehicleCoupling, pedalB: number, mu: number, h: number): number {
  const m = c.vehicle.massKg;
  const r = c.vehicle.wheelRadiusM;
  const v = x.vSpeed;
  const demand = pedalB * BRAKE_MAX_G * m * G;
  if (!(demand > 0)) {
    x.vBrk = v;
    x.absF = 0;
    x.absRelease = false;
    return 0;
  }
  if (x.vBrk > v || !Number.isFinite(x.vBrk)) x.vBrk = v;
  let fb = demand;
  if (c.abs && v > ABS_MIN_SPEED_MS) {
    const sB = slipRatio(x.vBrk, v);
    if (!x.absRelease && sB < ABS_RELEASE_SLIP) {
      x.absRelease = true;
      // lock pressure: the pressure at which the wheel just passed the μ peak (adapts every cycle)
      x.absRef = clamp(x.absF > 0 ? x.absF : demand, 1, demand);
      x.absCycles++;
      x.absT = 0;
    } else if (x.absRelease && sB > ABS_REAPPLY_SLIP) x.absRelease = false;
    if (x.absRelease) {
      // outlet valve: the pressure falls ≈ exponentially (τ = 1/ABS_RELEASE_RATE), never slower than towards the
      // estimated lock pressure
      x.absF = Math.max(0, x.absF - ABS_RELEASE_RATE * Math.max(x.absF, x.absRef) * h);
      x.absT = 0;
    }
    else if (x.absT > 0.5) x.absF = demand; // not regulating: driver pressure passes straight through
    else {
      // re-apply: a steep first step up to ≈ 90 % of the last lock pressure, then a slow ramp that finds the peak
      const rate = x.absF < 0.9 * x.absRef ? ABS_STEP_RATE : ABS_BUILD_RATE;
      x.absF = Math.min(demand, x.absF + rate * x.absRef * h);
    }
    fb = x.absF;
  } else {
    x.absF = demand;
    x.absRelease = false;
  }
  const N = m * G;
  const mB = BRAKED_INERTIA / (r * r);
  const tyre = (w: number) => -mu * N * tyreForceFactor(slipRatio(w, v));
  const w0 = x.vBrk;
  const F0 = tyre(w0);
  if (w0 <= 1e-6 && F0 <= fb) x.vBrk = 0; // locked wheel, held by static brake friction
  else {
    const eps = 0.01;
    const k = Math.max(0, (tyre(w0 - eps) - tyre(w0 + eps)) / (2 * eps));
    x.vBrk = clamp(w0 + (h * (F0 - fb)) / (mB + h * k), 0, v);
  }
  return Math.max(0, tyre(x.vBrk));
}

/** Longitudinal slip (v_wheel − v) / max(|v_wheel|, |v|, 1 m/s): 0 rolling, → 1 spinning, < 0 braking / locking. */
export function slipRatio(vWheel: number, v: number): number {
  return (vWheel - v) / Math.max(Math.abs(vWheel), Math.abs(v), 1);
}

function solve2(a11: number, a12: number, a21: number, a22: number, b1: number, b2: number): [number, number] {
  const det = a11 * a22 - a12 * a21;
  return [(b1 * a22 - a12 * b2) / det, (a11 * b2 - a21 * b1) / det];
}

/** 3×3 linear solve (Cramer's rule; the matrix is diagonally dominant). */
function solve3(A: number[][], b: number[]): [number, number, number] {
  const d = (M: number[][]) =>
    M[0]![0]! * (M[1]![1]! * M[2]![2]! - M[1]![2]! * M[2]![1]!) -
    M[0]![1]! * (M[1]![0]! * M[2]![2]! - M[1]![2]! * M[2]![0]!) +
    M[0]![2]! * (M[1]![0]! * M[2]![1]! - M[1]![1]! * M[2]![0]!);
  const D = d(A);
  const col = (k: number) => A.map((row, j) => row.map((v, c) => (c === k ? b[j]! : v)));
  return [d(col(0)) / D, d(col(1)) / D, d(col(2)) / D];
}

/**
 * Service-brake pedal equivalent while the parking brake is applied and the car still rolls (issue #91 review): the
 * driver's pedal, at least HOLD_ROLL_G, capped at 0.8·μ so the wheels do not lock (EPB "dynamic braking" via the
 * ESP hydraulics decelerates without locking, Bosch Kraftfahrtechnisches Taschenbuch [B2], vehicle.md §7).
 */
/** Speed below which the applied parking brake counts as standing (0.1 km/h), m/s (issue #91 review). */
const HOLD_STOP_MS = 0.03;

function rollingHoldBrake(c: VehicleCoupling): number {
  const driver = clamp(c.brake ?? 0, 0, 1);
  const mu = c.grip !== undefined && Number.isFinite(c.grip) ? Math.max(0.01, c.grip) : 1;
  const hold = Math.min(HOLD_ROLL_G, 0.8 * mu) / BRAKE_MAX_G;
  return Math.max(driver, hold);
}

/**
 * Parking brake applied at standstill (issue #91, docs/research/vehicle.md §7): the braked wheels are locked, so the gearbox output
 * stands still. The engine works against the input shaft at rest: a converter is loaded at stall (pump torque
 * λ(0)·(n/K)², converter.ts) and the idle governor holds the speed; a clutch slips (it is opened by the drivetrain).
 * Vehicle: the drive force through the turbine/clutch, the downhill force m·g·sin θ (Mitschke/Wallentowitz [B5]) and
 * the static friction of parking brake, Auto-Hold hydraulics (engine running) and service brake, together at most
 * μ·m·g·cos θ (tyre), see holdCapN. The car stays at v = 0 while F_drive − F_grade ≤ F_hold; above the limit it
 * slides in the frame's drive direction (stepVehicle mirrors it for R / N backwards, §3). A rolling car is braked in stepVehicle (rollingHoldBrake) instead.
 */
function heldStep(x: Internal, c: VehicleCoupling, engineTorqueNm: number, J: number, h: number, mu?: number) {
  const veh = c.vehicle;
  const m = veh.massKg;
  const r = veh.wheelRadiusM;
  const i = c.totalRatio;
  const eta = clamp(c.efficiency, 0.5, 1);
  const wEng = x.rpm / RPM_PER_RADS;
  const cap = clamp(c.clutch, 0, 1) * c.clutchCapacityNm;
  const gr = gradeOf(c);
  const muEff = mu ?? 1;
  let pump = 0;
  let tIn = 0;
  if (i > 0 && c.converter) {
    const t = converterTorques(c.converter, x.rpm, 0);
    const l = cap * Math.tanh(wEng / 3);
    pump = t.pumpNm + l;
    tIn = t.turbineNm + l;
  } else if (i > 0) {
    pump = cap * Math.tanh(wEng / 3);
    tIn = pump * (pump > 0 ? Math.max(1, c.torqueRatio ?? 1) : 1);
  }
  let wE = wEng + ((engineTorqueNm - pump) / J) * h;
  if (wE < 0) wE = 0;
  x.rpm = wE * RPM_PER_RADS;
  const fWheelie = wheelieLimitN(veh);
  const fDrive = i > 0 ? Math.min(fWheelie, (tIn * i * (tIn >= 0 ? eta : 1 / eta)) / r) : 0;
  const fGrade = m * G * gr.sin;
  const fHold = parkedHoldN(x, c, gr.cos, muEff);
  const v0 = x.vSpeed;
  // (practically) at rest – stepVehicle calls this only below HOLD_STOP_MS: static friction holds it at v = 0, beyond
  // the holding force it slides forward
  const net = fDrive - fGrade;
  x.vSpeed = net > fHold ? v0 + ((net - SLIDE_FACTOR * fHold) / m) * h : 0;
  x.grip = muEff;
  x.vWheel = 0;
  x.vBrk = 0;
  x.absF = 0;
  x.absRelease = false;
  x.spin = false;
  x.locked = x.vSpeed > 0.5;
  x.tyreF = x.vSpeed > 0 ? -SLIDE_FACTOR * fHold : 0;
  x.aLong += ((x.vSpeed - v0) / h - x.aLong) * Math.min(1, h / 0.02);
}

/** Static holding force of the applied parking brake + Auto-Hold hydraulics + service brake, tyre-limited, N (issue #91). */
function parkedHoldN(x: Internal, c: VehicleCoupling, cos: number, mu = c.grip !== undefined && Number.isFinite(c.grip) && c.vehicle.driveLayout !== undefined ? Math.max(0.01, c.grip) : 1): number {
  const m = c.vehicle.massKg;
  const pedalB = clamp(c.brake ?? 0, 0, 1);
  return Math.min(mu * m * G * cos, holdCapN(c.vehicle, mu, cos, x.running) + Math.min(pedalB * BRAKE_MAX_G, mu) * m * G * cos);
}

/** Service-brake force at the driven wheels, N (issue #104, vehicle.ts drivenBrakeN). */
function drivenBrakeN(c: VehicleCoupling, pedalB: number): number {
  return drivenBrakeForceN(c.vehicle, pedalB, gradeOf(c).cos);
}

/**
 * Brake stand / stall test at standstill (issue #104, docs/research/vehicle.md §4): the service brake acts on the
 * wheels, so a converter in D is loaded at stall (turbine at rest, pump torque λ(0)·(n/K)², converter.ts) and the
 * engine settles where its torque equals the pump torque – the stall speed. The driven wheels stay at rest while the
 * drive force at the wheel is below their brake force plus the static tyre force μ·N_d; the car stays while the
 * force the driven tyres pass to the road (drive − own brake) minus the downhill force is held by the other axle's
 * brake, tyre-limited (Coulomb friction, Mitschke/Wallentowitz [B5]). Otherwise false: the wheels spin against their
 * brake (stepVehicle, fBd) or the car slides off.
 */
function brakeStandStep(x: Internal, c: VehicleCoupling, engineTorqueNm: number, J: number, h: number, pedalB: number): boolean {
  const veh = c.vehicle;
  const m = veh.massKg;
  const i = c.totalRatio;
  const eta = clamp(c.efficiency, 0.5, 1);
  const wEng = x.rpm / RPM_PER_RADS;
  const cap = clamp(c.clutch, 0, 1) * c.clutchCapacityNm;
  const gr = gradeOf(c);
  const mu = Math.max(0.01, c.grip!) * gr.cos;
  let pump = 0;
  let tIn = 0;
  if (i > 0 && c.converter) {
    const t = converterTorques(c.converter, x.rpm, 0);
    const l = cap * Math.tanh(wEng / 3);
    pump = t.pumpNm + l;
    tIn = t.turbineNm + l;
  } else if (i > 0) {
    pump = cap * Math.tanh(wEng / 3);
    tIn = pump * (pump > 0 ? Math.max(1, c.torqueRatio ?? 1) : 1);
  }
  const fDrive = i > 0 ? Math.min(wheelieLimitN(veh), (tIn * i * (tIn >= 0 ? eta : 1 / eta)) / veh.wheelRadiusM) : 0;
  const nD = Math.min(m * G, drivenAxleLoadN(veh, 0)) * gr.cos;
  const fBd = drivenBrakeN(c, pedalB);
  const fBnd = Math.max(0, pedalB * BRAKE_MAX_G * m * G * gr.cos - fBd);
  const fRoad = Math.max(0, fDrive - fBd);
  if (fDrive > fBd + mu * nD || fRoad - m * G * gr.sin > Math.min(fBnd, mu * (m * G * gr.cos - nD))) return false;
  const wE = Math.max(0, wEng + ((engineTorqueNm - pump) / J) * h);
  x.rpm = wE * RPM_PER_RADS;
  x.grip = mu;
  x.vSpeed = 0;
  x.vWheel = 0;
  x.vBrk = 0;
  x.absF = 0;
  x.absRelease = false;
  x.spin = false;
  x.locked = false;
  x.tyreF = fRoad;
  x.aLong += (0 - x.aLong) * Math.min(1, h / 0.02);
  return true;
}

/**
 * Driven wheels rolling without slip (pre-#22 model; also used at standstill with the brake held). Clutch closed and
 * synchronised: rigid coupling, engine inertia reflected to the wheel; otherwise a slipping clutch friction torque.
 * With mu set, the service brake is limited to μ·m·g.
 */
function tiedStep(x: Internal, c: VehicleCoupling, engineTorqueNm: number, J: number, h: number, mu?: number) {
  const veh = c.vehicle;
  const r = veh.wheelRadiusM;
  const i = c.totalRatio;
  const eta = clamp(c.efficiency, 0.5, 1);
  const wEng = x.rpm / RPM_PER_RADS;
  const wIn = i > 0 ? (x.vSpeed / r) * i : 0;
  const lock = clamp(c.clutch, 0, 1);
  const cap = lock * c.clutchCapacityNm;
  // service brake: friction brake up to μ·m·g (μ ≈ 1.0 without tyre data, road tyre on dry asphalt) [S]. While
  // moving it opposes the motion; at rest it acts as static friction and holds the car against drive force (review #20).
  const pedalB = clamp(c.brake ?? 0, 0, 1);
  const brakeCapN = mu === undefined ? pedalB * 1.0 * veh.massKg * G : Math.min(pedalB * BRAKE_MAX_G, mu) * veh.massKg * G;
  const atRest = x.vSpeed <= 1e-3;
  // gradient (issue #23): at rest the car only starts to roll downhill or when the drive beats the slope; within the
  // frame it never rolls against the drive direction (hill-hold, docs/research/vehicle.md §3; stepVehicle mirrors for R)
  const gr = gradeOf(c);
  const fGrade = gradeForceN(c, veh.massKg, gr.sin);
  const fRes = roadLoadN(veh, x.vSpeed, airRho(c), gr.cos) + fGrade + (atRest ? 0 : brakeCapN);
  const net = (fDrive: number) => (atRest ? Math.max(0, fDrive - fGrade - brakeCapN) : fDrive - fRes);
  x.grip = mu ?? 1;
  const slip = wEng - wIn;
  const fWheelie = wheelieLimitN(veh);
  const cut = (f: number) => (f > fWheelie ? fWheelie : f);
  const v0 = x.vSpeed;
  if (i > 0 && lock > 0.98 && Math.abs(slip) < 2 && Math.abs(engineTorqueNm) <= cap * 1.2) {
    const mEff = veh.massKg + (J * i * i) / (r * r);
    const fDrive = cut((engineTorqueNm * i * (engineTorqueNm >= 0 ? eta : 1 / eta)) / r);
    x.vSpeed = Math.max(0, x.vSpeed + (net(fDrive) / mEff) * h);
    x.rpm = ((x.vSpeed / r) * i) * RPM_PER_RADS;
    x.tyreF = fDrive;
  } else if (c.converter && i > 0) {
    // torque converter (issue #14) + lock-up clutch, explicit (the converter is soft against J and the mass)
    const t = converterTorques(c.converter, x.rpm, wIn * RPM_PER_RADS);
    const l = cap * Math.tanh(slip / 3);
    let wE = wEng + ((engineTorqueNm - t.pumpNm - l) / J) * h;
    if (wE < 0) wE = 0;
    x.rpm = wE * RPM_PER_RADS;
    const tt = t.turbineNm + l;
    const fDrive = cut((tt * i * (tt >= 0 ? eta : 1 / eta)) / r);
    x.vSpeed = Math.max(0, x.vSpeed + (net(fDrive) / veh.massKg) * h);
    x.tyreF = fDrive;
  } else {
    const tc = i > 0 ? cap * Math.tanh(slip / 3) : 0;
    let wE = wEng + ((engineTorqueNm - tc) / J) * h;
    if (wE < 0) wE = 0;
    x.rpm = wE * RPM_PER_RADS;
    const kConv = tc > 0 ? Math.max(1, c.torqueRatio ?? 1) : 1;
    const fDrive = i > 0 ? cut((tc * kConv * i * (tc >= 0 ? eta : 1 / eta)) / r) : 0;
    x.vSpeed = Math.max(0, x.vSpeed + (net(fDrive) / veh.massKg) * h);
    x.tyreF = fDrive;
  }
  x.vWheel = x.vSpeed;
  x.vBrk = x.vSpeed;
  x.absF = 0;
  x.spin = false;
  x.locked = false;
  x.aLong += ((x.vSpeed - v0) / h - x.aLong) * Math.min(1, h / 0.02);
}
