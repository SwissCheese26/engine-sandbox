// Cockpit extras (#83), pure and DOM-free so they are unit-tested: the additional gauges of the console strip
// ("Zusatzinstrumente" like in a tuner car), the scales of the truck/bus design and the tuning bar. Everything shown
// here is a value the core reports or a value of the engine configuration; nothing is estimated in the UI.
import { AIR_SPRING_BAR, AIR_WARN_BAR, RETARDER_STAGES, TYRE_HEAT, type EngineConfig, type EngineLimits, type FuelKind, type GearboxThermalSpec, type WarningCode } from "../../core/index.ts";
import { fmt } from "../format.ts";
import type { UnitPrefs } from "../settings.ts";
import { toUnit } from "../units.ts";
import { GAUGE_IDS, type GaugeId } from "./designs.ts";
import { torqueAt, type CurvePoint } from "./logic.ts";

// ── additional gauges ────────────────────────────────────────────────────────────────────────────────────────────
// (ids, labels and validation live in designs.ts, next to the field ids, so settings.ts stays free of unit code)

/** What the engine and the vehicle on the dyno have (which gauges can show something). */
export interface GaugeContext {
  turbo: boolean;
  gearOil?: boolean;
  /** Vehicle on the chassis dyno: tyre temperature (#144). */
  tyre?: boolean;
  /** The core reports the charge-air temperature (#105). */
  intake?: boolean;
  /** Truck or bus on the chassis dyno: air brake and retarder (#83). */
  commercial?: boolean;
  /** SCR diesel in a vehicle (#83). */
  adblue?: boolean;
  /** Motorcycle on a route with curves (#83). */
  lean?: boolean;
  /** Engine with a catalyst (#135). */
  cat?: boolean;
  /** Drive (#179): a combustion engine drives (combustion car, hybrid), electric motors drive (EV, hybrid). */
  engine?: boolean;
  electric?: boolean;
}

/**
 * Boost only on charged engines; the gearbox oil only while a vehicle is on the dyno and the drivetrain reports its
 * temperature (#53, DrivetrainState.gearboxOilC); air pressure and retarder on trucks and buses, AdBlue with SCR,
 * lean on a motorcycle on a curved route (#83); engine power and fuel with an engine, electric power and kWh with
 * motors (#179); the others always.
 */
export function gaugeAvailable(id: GaugeId, c: GaugeContext): boolean {
  // a pure electric car (#179) has none of the engine's gauges
  const ice = c.engine !== false;
  switch (id) {
    case "boost": return ice && c.turbo;
    case "oilP":
    case "oilT":
    case "lambda":
    case "egt": return ice;
    case "gearOil": return !!c.gearOil;
    case "tyre": return !!c.tyre;
    case "intake": return ice && !!c.intake;
    case "air":
    case "retarder": return !!c.commercial;
    case "adblue": return ice && !!c.adblue;
    case "lean": return !!c.lean;
    case "cat": return ice && !!c.cat;
    case "icePower":
    case "fuelCons": return !!c.engine;
    case "ePower":
    case "eCons": return !!c.electric;
    default: return true;
  }
}

/** Why a gauge cannot be chosen (tooltip of its disabled checkbox). */
export function gaugeUnavailableHint(id: GaugeId): string {
  switch (id) {
    case "gearOil":
    case "tyre": return "Nur mit Fahrzeug auf dem Prüfstand";
    case "boost": return "Saugmotor: kein Ladedruck";
    case "air":
    case "retarder": return "Nur Lkw und Bus auf dem Prüfstand";
    case "adblue": return "Nur Diesel mit SCR im Fahrzeug";
    case "lean": return "Nur Motorrad auf einer kurvigen Strecke";
    case "cat": return "Motor ohne Katalysator";
    case "icePower":
    case "fuelCons": return "Nur mit Verbrennungsmotor (auch Hybrid)";
    case "ePower":
    case "eCons": return "Nur mit Elektro- oder Hybridantrieb";
    default: return "";
  }
}

/** Toggles one gauge in a choice (kept in strip order). */
export function toggleGauge(list: readonly GaugeId[], id: GaugeId, on: boolean): GaugeId[] {
  return GAUGE_IDS.filter((g) => (g === id ? on : list.includes(g)));
}

export interface GaugeScale {
  /** Display units. */
  min: number;
  max: number;
  major: number;
  minor: number;
  /** Signal-yellow limit zone (display units), from the engine limits. */
  zone?: { from: number; to: number };
  /** Red zone (display units): the gearbox control unit's protection mode (or damage without one). */
  red?: { from: number; to: number };
}

/** Thresholds of the gearbox oil gauge: warning, TCU protection and damage of the gearbox kind (gearbox-thermal.ts). */
export type GearOilLimits = Pick<GearboxThermalSpec, "warnC" | "protectC" | "damageC">;

/** Scale of a gauge in display units. Limit zones come from EngineLimits (limits.ts), never from the UI. */
/** Peak powers for the power gauges (#179), kW: the engine's and the electric system's. */
export interface DrivePeaks {
  iceKw: number;
  eKw: number;
}

export function gaugeScale(id: GaugeId, lim: EngineLimits, fuel: FuelKind, u: UnitPrefs, gear?: GearOilLimits, sys?: 1 | 2, peaks?: DrivePeaks): GaugeScale {
  const T = (c: number) => toUnit("temp", c, u.temp);
  const P = (b: number) => toUnit("pressure", b, u.pressure);
  switch (id) {
    case "boost": {
      const top = P(Math.max(1, Math.ceil(lim.boostMaxBar * 1.25 * 2) / 2));
      return { min: 0, max: top, major: top / 2, minor: top / 4, zone: lim.boostMaxBar > 0 ? { from: P(lim.boostMaxBar), to: top } : undefined };
    }
    case "oilP": {
      const top = P(6);
      return { min: 0, max: top, major: top / 3, minor: top / 6, zone: { from: 0, to: P(lim.oilPressureMinBar) } };
    }
    case "oilT": {
      const a = T(50);
      const b = T(150);
      return { min: a, max: b, major: (b - a) / 4, minor: (b - a) / 8, zone: { from: T(Math.min(150, lim.oilMaxC)), to: b } };
    }
    case "gearOil": {
      // 40–160 °C: a warm gearbox runs at 80–95 °C (docs/research/vehicle.md §8); yellow from the warning threshold,
      // red from the TCU protection mode (manual gearboxes have none: red from the damage reference temperature)
      const a = T(40);
      const b = T(160);
      const scale: GaugeScale = { min: a, max: b, major: (b - a) / 4, minor: (b - a) / 12 };
      if (!gear) return scale;
      const redC = Math.min(160, gear.protectC ?? gear.damageC);
      return { ...scale, zone: { from: T(Math.min(160, gear.warnC)), to: T(redC) }, red: { from: T(redC), to: b } };
    }
    case "tyre": {
      // 0–160 °C hot zone (#144, core tyre-heat.ts TYRE_HEAT): yellow from the warning, red from the damage threshold
      const a = T(0);
      const b = T(160);
      return { min: a, max: b, major: (b - a) / 4, minor: (b - a) / 16, zone: { from: T(TYRE_HEAT.warnC), to: T(TYRE_HEAT.limitC) }, red: { from: T(TYRE_HEAT.limitC), to: b } };
    }
    case "lambda":
      // petrol runs around λ 1 (rich at full load), a diesel always lean (smoke limit ≈ 1.15–1.6, idle far above)
      return fuel === "petrol" ? { min: 0.7, max: 1.3, major: 0.3, minor: 0.1 } : { min: 1, max: 4, major: 1, minor: 0.5 };
    case "egt": {
      const a = T(100);
      const b = T(1100);
      return { min: a, max: b, major: (b - a) / 5, minor: (b - a) / 10, zone: { from: T(Math.min(1100, lim.egtMaxC)), to: b } };
    }
    case "cat": {
      // 0–1000 °C, yellow from the overheat threshold 900 °C (core simulator.ts CAT_OVERHEAT_C)
      const a = T(0);
      const b = T(1000);
      return { min: a, max: b, major: (b - a) / 5, minor: (b - a) / 10, zone: { from: T(900), to: b } };
    }
    case "intake": {
      const a = T(-20);
      const b = T(100);
      return { min: a, max: b, major: (b - a) / 4, minor: (b - a) / 12 };
    }
    case "battery":
      // 8–16 V (16–32 V at 24 V): red below the rest voltage of a flat battery (≈ 11,8 V), commercial.md §8
      return { min: 8 * (sys ?? 1), max: 16 * (sys ?? 1), major: 2 * (sys ?? 1), minor: 0.5 * (sys ?? 1), red: { from: 8 * (sys ?? 1), to: 11.8 * (sys ?? 1) } };
    case "air": {
      // 0–12 bar manometer; yellow below the warning, red below the spring brakes (commercial.md §5)
      const top = P(12);
      return { min: 0, max: top, major: top / 6, minor: top / 24, zone: { from: P(AIR_SPRING_BAR), to: P(AIR_WARN_BAR) }, red: { from: 0, to: P(AIR_SPRING_BAR) } };
    }
    case "retarder":
      return { min: 0, max: RETARDER_STAGES, major: 1, minor: 1 };
    case "adblue":
      return { min: 0, max: 100, major: 25, minor: 12.5, zone: { from: 0, to: 10 } };
    case "lean":
      return { min: -60, max: 60, major: 30, minor: 10 };
    // #179: engine power 0 … 115 % of its peak; motor output from −30 % (regeneration) to 110 % of the system power
    case "icePower": {
      const top = niceTop(toUnit("power", Math.max(20, (peaks?.iceKw ?? 100) * 1.15), u.power));
      return { min: 0, max: top, major: top / 4, minor: top / 8 };
    }
    case "ePower": {
      const e = Math.max(20, peaks?.eKw ?? 100);
      const top = niceTop(toUnit("power", e * 1.1, u.power));
      return { min: -top / 4, max: top, major: top / 4, minor: top / 8 };
    }
    // consumption: 0–20 l/100 km (0–40 km/l, 0–80 mpg); 0–50 kWh/100 km (0–80 kWh/100 mi)
    case "fuelCons": {
      const top = u.fuel === "mpg" ? 80 : u.fuel === "km/l" ? 40 : 20;
      return { min: 0, max: top, major: top / 4, minor: top / 8 };
    }
    case "eCons": {
      const top = u.distance === "mi" ? 80 : 50;
      return { min: 0, max: top, major: top / 4, minor: top / 8 };
    }
  }
}

/** Round scale end: 1, 2 or 5 × 10ⁿ at or above v. */
function niceTop(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((k) => k * p >= v) ?? 10) * p;
}

/** Raw values of the gauges (base units). */
export interface GaugeInputs {
  boostBar: number;
  oilPressureBar: number;
  oilC: number;
  lambda: number;
  egtC: number;
  /** Gearbox oil (#53), NaN/undefined without a vehicle. */
  gearboxOilC?: number;
  /** Tyre hot zone (#144), NaN/undefined without a vehicle. */
  tyreCarcassC?: number;
  /** Vehicle systems (#83); NaN/undefined where the vehicle has none. */
  intakeAirC?: number;
  /** Catalyst temperature (#135), NaN/undefined without a catalyst. */
  catalystC?: number;
  batteryV?: number;
  airBar?: number;
  retarderStage?: number;
  adblueShare?: number;
  leanDeg?: number;
  /** Drive (#179): engine power and motor output, kW (motor − while regenerating); consumption now, l/100 km and kWh/100 km. */
  icePowerKw?: number;
  ePowerKw?: number;
  fuelL100?: number;
  eKwh100?: number;
}

/** Display unit of a gauge. */
export function gaugeUnit(id: GaugeId, u: UnitPrefs): string {
  switch (id) {
    case "lambda": return "λ";
    case "oilP":
    case "boost":
    case "air": return u.pressure;
    case "battery": return "V";
    case "retarder": return "Stufe";
    case "adblue": return "%";
    case "lean": return "°";
    case "icePower":
    case "ePower": return u.power;
    case "fuelCons": return u.fuel;
    case "eCons": return u.distance === "mi" ? "kWh/100 mi" : "kWh/100 km";
    default: return u.temp;
  }
}

/** Value of a gauge in display units (boost below ambient reads 0, like the gauge of a car). */
export function gaugeValue(id: GaugeId, v: GaugeInputs, u: UnitPrefs): number {
  switch (id) {
    case "boost": return toUnit("pressure", Math.max(0, v.boostBar), u.pressure);
    case "oilP": return toUnit("pressure", v.oilPressureBar, u.pressure);
    case "oilT": return toUnit("temp", v.oilC, u.temp);
    case "gearOil": return toUnit("temp", v.gearboxOilC ?? Number.NaN, u.temp);
    case "tyre": return toUnit("temp", v.tyreCarcassC ?? Number.NaN, u.temp);
    case "lambda": return v.lambda;
    case "egt": return toUnit("temp", v.egtC, u.temp);
    case "intake": return toUnit("temp", v.intakeAirC ?? Number.NaN, u.temp);
    case "cat": return toUnit("temp", v.catalystC ?? Number.NaN, u.temp);
    case "battery": return v.batteryV ?? Number.NaN;
    case "air": return toUnit("pressure", v.airBar ?? Number.NaN, u.pressure);
    case "retarder": return v.retarderStage ?? Number.NaN;
    case "adblue": return (v.adblueShare ?? Number.NaN) * 100;
    case "lean": return v.leanDeg ?? Number.NaN;
    case "icePower": return toUnit("power", v.icePowerKw ?? Number.NaN, u.power);
    case "ePower": return toUnit("power", v.ePowerKw ?? Number.NaN, u.power);
    case "fuelCons": return toUnit("fuel", v.fuelL100 ?? Number.NaN, u.fuel);
    case "eCons": return (v.eKwh100 ?? Number.NaN) * (u.distance === "mi" ? 1.609344 : 1);
  }
}

/** Share 0 … 1 of a value on its scale (bar gauges); NaN reads 0. */
export function gaugeFraction(v: number, s: { min: number; max: number }): number {
  if (!Number.isFinite(v) || !(s.max > s.min)) return 0;
  return Math.min(1, Math.max(0, (v - s.min) / (s.max - s.min)));
}

// ── truck / bus design ──────────────────────────────────────────────────────────────────────────────────────────

/** Speedometer of commercial vehicles: 0–125 km/h (0–80 mph), numerals every 20 (10) like a truck cluster. */
export function truckSpeedScale(unit: string): { max: number; major: number; minor: number } {
  return unit === "mph" ? { max: 80, major: 10, minor: 5 } : { max: 125, major: 20, minor: 5 };
}

/** Rev counter of commercial vehicles: up to the limiter + ≥ 300 rpm on a 500 step, numerals in hundreds (0 … 25). */
export function truckTachoScale(revLimitRpm: number): { max: number; major: number; minor: number; labelDiv: number } {
  const max = Math.max(2500, Math.ceil((revLimitRpm + 300) / 500) * 500);
  return { max, major: 500, minor: 100, labelDiv: 100 };
}

/**
 * Green economy band of a commercial-vehicle rev counter: the torque plateau of the full-load curve, where the engine
 * delivers at least `share` (95 %) of its peak torque. Truck diesels are specified this way (e.g. Scania DC16
 * "3300 Nm @ 950–1350", docs/research/commercial.md §2), and the green band of their clusters marks that range.
 * Rounded to 50 rpm; null without a curve.
 */
export function economyBand(curve: readonly CurvePoint[], share = 0.95): { from: number; to: number } | null {
  if (curve.length < 2) return null;
  const peak = Math.max(...curve.map((p) => p.torqueNm));
  if (!(peak > 0)) return null;
  const lo = curve[0]!.rpm;
  const hi = curve[curve.length - 1]!.rpm;
  let from = Number.NaN;
  let to = Number.NaN;
  for (let rpm = lo; rpm <= hi; rpm += 10) {
    if (torqueAt(curve, rpm) >= share * peak) {
      if (Number.isNaN(from)) from = rpm;
      to = rpm;
    } else if (!Number.isNaN(from)) break;
  }
  if (Number.isNaN(from) || to - from < 50) return null;
  return { from: Math.round(from / 50) * 50, to: Math.round(to / 50) * 50 };
}

export type BrakeState = "none" | "ready" | "active";

/**
 * Engine brake indicator (EngineConfig.engineBrake, EngineState.engineBrakeActive, issue #31). While it acts, the
 * braking power is the negative brake power of the state. The retarder is a separate brake (vehicle-systems.ts, #83).
 */
export function engineBrakeInfo(cfg: EngineConfig, active: boolean, powerKw: number, u: UnitPrefs): { state: BrakeState; kind: string; value: string } {
  const eb = cfg.engineBrake;
  if (!eb) return { state: "none", kind: "", value: "nicht verbaut" };
  const kind = eb.kind === "decompression" ? "Dekompressionsbremse" : "Auspuffklappe";
  if (!active) return { state: "ready", kind, value: "bereit" };
  return { state: "active", kind, value: `${fmt(toUnit("power", Math.max(0, -powerKw), u.power))} ${u.power}` };
}

// ── tuning bar ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface TuneItem {
  key: "boost" | "map" | "mix" | "knock" | "limit";
  label: string;
  value: string;
  /** Shown highlighted: the ECU limit acts right now. */
  active?: boolean;
  /** Signal colour: the core raises a warning for it (overboost, knock). */
  warn?: boolean;
}

export interface TuneInputs {
  boostBar: number;
  knock: number;
  torqueLimited?: boolean;
  warnings: readonly WarningCode[];
}

const signed = (v: number, d = 1) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${fmt(Math.abs(v), d)}`;

/**
 * The tuning bar: boost target (InductionConfig.boostTargetBar) vs actual, the calibration offsets of the ECU map
 * (ignition advance or start of injection relative to the calibrated map, full-load λ / smoke limit), knock (petrol)
 * and the ECU power/torque limit with its state (issues #18, #31). All from the config and the engine state.
 */
export function tuneItems(cfg: EngineConfig, s: TuneInputs, u: UnitPrefs): TuneItem[] {
  const out: TuneItem[] = [];
  const pd = u.pressure === "bar" ? 2 : 1;
  const P = (b: number) => fmt(toUnit("pressure", b, u.pressure), pd);
  if (cfg.induction.aspiration !== "naturally-aspirated") {
    out.push({ key: "boost", label: "Ladedruck Soll / Ist", value: `${P(cfg.induction.boostTargetBar)} / ${P(Math.max(0, s.boostBar))} ${u.pressure}`, warn: s.warnings.includes("overboost") });
  }
  const f = cfg.fuelSystem;
  if (f.kind === "petrol") {
    out.push({ key: "map", label: "Zündung zum Kennfeld", value: `${signed(f.ignitionAdvanceOffsetDeg)} °KW` });
    out.push({ key: "mix", label: "Vollast-λ", value: fmt(f.fullLoadLambda, 2) });
    out.push({ key: "knock", label: "Klopfen", value: `${fmt(Math.min(1, Math.max(0, s.knock)) * 100)} %`, warn: s.warnings.includes("knock") });
  } else {
    out.push({ key: "map", label: "Förderbeginn zum Kennfeld", value: `${signed(f.injectionTimingOffsetDeg)} °KW` });
    out.push({ key: "mix", label: "Rauchgrenze λ", value: fmt(f.smokeLimitLambda, 2) });
  }
  const parts: string[] = [];
  if (cfg.ecuPowerLimitKw !== undefined) parts.push(`${fmt(toUnit("power", cfg.ecuPowerLimitKw, u.power))} ${u.power}`);
  if (cfg.ecuTorqueLimitNm !== undefined) parts.push(`${fmt(toUnit("torque", cfg.ecuTorqueLimitNm, u.torque))} ${u.torque}`);
  const active = parts.length > 0 && !!s.torqueLimited;
  out.push({ key: "limit", label: "Leistungsgrenze", value: parts.length ? `${parts.join(" · ")}${active ? " · greift" : ""}` : "keine", active });
  return out;
}
