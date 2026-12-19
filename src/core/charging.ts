/**
 * Charging from the grid (issue #108): AC wallbox and DC fast charging with the real charge curve. Pure, no DOM.
 * docs/research/electric.md §7.
 *
 * Power into the pack = the smallest of (§7.1 … §7.4):
 *  - the car's BMS curve: dcPeakKw × curve(SoC) (CC phase flat, CV/plating taper above ≈ 50 … 60 %), on AC the
 *    on-board charger (acKw);
 *  - the temperature window chargeTempFactor(T) × peak: a cold pack charges slowly (lithium plating, §7.2);
 *  - the charger: its power and its current at the pack voltage (500 A × 400 V = 200 kW at a 350-kW HPC);
 *    a pack above the charger's voltage needs the car's DC-DC booster (boostKw) or does not charge (§7.3);
 *  - the cell voltage limit U_max (battery.ts §3.3), which ends every charge in a real CV phase.
 * The pack is integrated with stepBattery (SoC by coulomb counting, Joule heat, chiller). On DC a cold pack is warmed
 * while it charges by the drive units' dissipation mode (PRECOND_HEATER_KW per motor, fed by the charger, §3.6).
 * Energy billed at the charger: pack energy / efficiency (AC 90 %, DC 96 %, §7.4).
 */
import { PRECOND_HEATER_KW, CELL_V_MAX, packAh, packEnergyKwh, packOcv, packResistance, stepBattery, type BatteryState } from "./battery.ts";
import type { EvChargeSpec, EvConfig } from "./types.ts";

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

export type ChargerId = "ac11" | "dc50" | "dc150" | "sc-v3" | "hpc350";

export interface ChargerSpec {
  id: ChargerId;
  label: string;
  kind: "ac" | "dc";
  /** Max output, kW. */
  maxKw: number;
  /** DC output voltage and current limits (AC: not used). */
  maxV: number;
  maxA: number;
  /** Energy price, €/kWh (Germany 2025, ad-hoc, [S] §7.4). */
  priceEurKwh: number;
  /** Charger-to-pack efficiency (losses billed but not stored). */
  efficiency: number;
}

/** The charger types (§7.3; voltage and current from typical CCS hardware, [S] where marked in the doc). */
export const CHARGERS: Record<ChargerId, ChargerSpec> = {
  ac11: { id: "ac11", label: "Wallbox AC 11 kW", kind: "ac", maxKw: 11, maxV: 400, maxA: 16, priceEurKwh: 0.39, efficiency: 0.9 },
  dc50: { id: "dc50", label: "DC 50 kW (400 V)", kind: "dc", maxKw: 50, maxV: 500, maxA: 125, priceEurKwh: 0.59, efficiency: 0.96 },
  dc150: { id: "dc150", label: "DC 150 kW (400 V)", kind: "dc", maxKw: 150, maxV: 500, maxA: 375, priceEurKwh: 0.65, efficiency: 0.96 },
  "sc-v3": { id: "sc-v3", label: "Supercharger V3 250 kW (400 V)", kind: "dc", maxKw: 250, maxV: 500, maxA: 631, priceEurKwh: 0.52, efficiency: 0.96 },
  hpc350: { id: "hpc350", label: "HPC 350 kW (800 V)", kind: "dc", maxKw: 350, maxV: 1000, maxA: 500, priceEurKwh: 0.69, efficiency: 0.96 },
};
export const CHARGER_IDS = Object.keys(CHARGERS) as ChargerId[];

/** Generic BMS curve for cars without their own (tuned packs, own builds) [S]. */
const DEFAULT_CURVE: readonly (readonly [number, number])[] = [[0, 0.8], [0.1, 1], [0.5, 1], [0.8, 0.45], [0.9, 0.25], [1, 0.05]];

/** The car's charging data, or a default from the pack: ≈ 1.5 C peak, 11 kW AC [S]. */
export function chargeSpecOf(ev: EvConfig): EvChargeSpec {
  return ev.charging ?? { dcPeakKw: Math.min(350, Math.round(1.5 * packEnergyKwh(ev.battery))), curve: DEFAULT_CURVE, acKw: 11 };
}

function curveAt(curve: EvChargeSpec["curve"], soc: number): number {
  if (!curve.length) return 1;
  if (soc <= curve[0]![0]) return curve[0]![1];
  for (let i = 1; i < curve.length; i++) {
    const [s1, v1] = curve[i]!;
    const [s0, v0] = curve[i - 1]!;
    if (soc <= s1) return v0 + ((v1 - v0) * (soc - s0)) / Math.max(1e-9, s1 - s0);
  }
  return curve[curve.length - 1]![1];
}

/**
 * Share of the peak charge power the BMS allows at a pack temperature (§7.2) [S]: plating risk below ≈ 25 °C, full
 * power 30 … 55 °C, hot derate to the cutoff at 65 °C (battery.ts).
 */
const TEMP_TABLE: readonly (readonly [number, number])[] = [[-20, 0.05], [-10, 0.1], [0, 0.2], [10, 0.4], [20, 0.7], [30, 1], [55, 1], [60, 0.5], [65, 0]];
export function chargeTempFactor(tempC: number): number {
  return curveAt(TEMP_TABLE, tempC);
}

export type ChargeLimit = "car" | "temperature" | "charger" | "voltage" | "cell" | "full" | "no-dc";

/** Charge power into the pack (kW) at a SoC and pack temperature, and what limits it. */
export function chargePowerKw(ev: EvConfig, charger: ChargerSpec, soc: number, tempC: number): { kw: number; limit: ChargeLimit } {
  const b = ev.battery;
  const spec = chargeSpecOf(ev);
  if (soc >= 0.9999) return { kw: 0, limit: "full" };
  if (charger.kind === "dc" && spec.dcPeakKw <= 0) return { kw: 0, limit: "no-dc" };
  const ocv = packOcv(b, soc);
  const peak = spec.dcPeakKw > 0 ? spec.dcPeakKw : spec.acKw;
  const cand: [number, ChargeLimit][] = [
    [(charger.kind === "ac" ? Math.min(spec.acKw, peak * curveAt(spec.curve, soc)) : peak * curveAt(spec.curve, soc)), "car"],
    // AC runs at ≤ 0.3 C: the plating limit only bites when it is very cold (reference 4 × acKw for a PHEV) [S]
    [(charger.kind === "ac" ? Math.max(peak, 4 * spec.acKw) : peak) * chargeTempFactor(tempC), "temperature"],
    [charger.kind === "ac" ? charger.maxKw : Math.min(charger.maxKw, (charger.maxA * Math.min(ocv, charger.maxV)) / 1000), "charger"],
  ];
  // 800-V pack at a 400-V charger: only through the car's booster (§7.3)
  if (charger.kind === "dc" && ocv > charger.maxV) cand.push([spec.boostKw ?? 0, "voltage"]);
  // cell voltage limit (CV): I ≤ (U_max − U_OCV) / R, P = (U_OCV + I·R)·I
  const R = packResistance(b, tempC);
  const iCv = Math.max(0, (b.seriesCells * CELL_V_MAX[b.chemistry] - ocv) / R);
  cand.push([((ocv + iCv * R) * iCv) / 1000, "cell"]);
  let best = cand[0]!;
  for (const c of cand) if (c[0] < best[0]) best = c;
  return { kw: Math.max(0, best[0]), limit: best[1] };
}

export interface ChargePoint {
  /** Session time, s; SoC 0 … 1; power into the pack, kW. */
  t: number;
  soc: number;
  kw: number;
}

export interface ChargeSessionOptions {
  /** SoC and pack temperature at the start. */
  soc: number;
  tempC: number;
  ambientC?: number;
  /** Stop at this SoC (default 0.8). */
  targetSoc?: number;
}

export interface ChargeSessionState {
  charger: ChargerId;
  /** Session time, s. */
  t: number;
  soc: number;
  tempC: number;
  /** Power into the pack and drawn at the charger (incl. losses and pack heater), kW. */
  kw: number;
  gridKw: number;
  /** Energy stored in the pack, billed at the charger (kWh), and its cost (€). */
  packKwh: number;
  gridKwh: number;
  costEur: number;
  limit: ChargeLimit;
  /** Pack heater running (cold pack on DC). */
  heating: boolean;
  targetSoc: number;
  done: boolean;
  points: ChargePoint[];
}

/** Pack temperature up to which the drive units warm a cold pack while it DC-charges, °C [S] §7.2. */
export const CHARGE_WARM_C = 30;
const MAX_S = 24 * 3600;

/**
 * One charging session: step() in real or sped-up time, fastForward() to the target ("Vorspulen"). The state carries
 * the curve recorded so far. Used by the sandbox and the career (Ladesäule).
 */
export class ChargeSession {
  readonly charger: ChargerSpec;
  private bat: BatteryState;
  private s: ChargeSessionState;
  private readonly ambientC: number;
  private lastPtSoc = -1;
  private lastPtT = -1e9;

  constructor(readonly ev: EvConfig, chargerId: ChargerId, o: ChargeSessionOptions) {
    this.charger = CHARGERS[chargerId];
    this.ambientC = o.ambientC ?? 20;
    this.bat = { soc: clamp(o.soc, 0, 1), tempC: o.tempC, v: packOcv(ev.battery, o.soc), a: 0 };
    const target = clamp(o.targetSoc ?? 0.8, 0, 1);
    this.s = { charger: chargerId, t: 0, soc: this.bat.soc, tempC: o.tempC, kw: 0, gridKw: 0, packKwh: 0, gridKwh: 0, costEur: 0, limit: "car", heating: false, targetSoc: target, done: this.bat.soc >= target, points: [] };
    this.sample(true);
  }

  get state(): Readonly<ChargeSessionState> {
    return this.s;
  }

  private sample(force = false) {
    const s = this.s;
    if (force || Math.abs(s.soc - this.lastPtSoc) >= 0.005 || s.t - this.lastPtT >= 60) {
      s.points.push({ t: s.t, soc: s.soc, kw: s.kw });
      this.lastPtSoc = s.soc;
      this.lastPtT = s.t;
    }
  }

  /** Advances the session by dt seconds of charging time (in ≤ 1 s steps). */
  step(dt: number): Readonly<ChargeSessionState> {
    const s = this.s;
    let left = Math.max(0, dt);
    while (left > 1e-9 && !s.done) {
      const h = Math.min(1, left);
      left -= h;
      const { kw, limit } = chargePowerKw(this.ev, this.charger, this.bat.soc, this.bat.tempC);
      const heater = this.charger.kind === "dc" && kw > 0 && this.bat.tempC < CHARGE_WARM_C ? PRECOND_HEATER_KW * this.ev.motors.length : 0;
      const soc0 = this.bat.soc;
      this.bat = stepBattery(this.ev.battery, this.bat, -kw, h, this.ambientC, heater);
      const stored = ((this.bat.soc - soc0) * packAh(this.ev.battery) * packOcv(this.ev.battery, (soc0 + this.bat.soc) / 2)) / 1000;
      const grid = (kw / this.charger.efficiency + heater) * (h / 3600);
      Object.assign(s, {
        t: s.t + h, soc: this.bat.soc, tempC: this.bat.tempC, kw, gridKw: kw / this.charger.efficiency + heater, limit, heating: heater > 0,
        packKwh: s.packKwh + stored, gridKwh: s.gridKwh + grid, costEur: (s.gridKwh + grid) * this.charger.priceEurKwh,
      });
      // done at the target, or when nothing flows any more (no DC socket, 800 V without booster)
      if (this.bat.soc >= s.targetSoc - 1e-6 || kw < 0.05 || s.t >= MAX_S) {
        s.done = true;
        this.sample(true);
      } else this.sample();
    }
    return s;
  }

  /** "Vorspulen": charges to the target in one go, with the same model; returns the final state. */
  fastForward(): Readonly<ChargeSessionState> {
    return this.step(MAX_S);
  }

  /** Minutes from now to a SoC, by charging a copy (NaN if it is never reached). */
  minutesTo(soc: number): number {
    if (this.s.soc >= soc) return 0;
    const c = new ChargeSession(this.ev, this.charger.id, { soc: this.bat.soc, tempC: this.bat.tempC, ambientC: this.ambientC, targetSoc: soc });
    const end = c.fastForward();
    return end.soc >= soc - 1e-3 ? end.t / 60 : Number.NaN;
  }
}

/** A whole session from `fromSoc` to `toSoc` (tests, career estimate). */
export function simulateCharge(ev: EvConfig, chargerId: ChargerId, fromSoc: number, toSoc: number, tempC: number, ambientC = 20): Readonly<ChargeSessionState> {
  return new ChargeSession(ev, chargerId, { soc: fromSoc, tempC, ambientC, targetSoc: toSoc }).fastForward();
}
