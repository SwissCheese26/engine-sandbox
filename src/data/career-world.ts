// Karriere (#199): the career's own world, no DOM, so all of it is tested.
// - Days and time of day run by themselves; the weather of a day follows from the career's seed and the day
//   (deterministic, can't be set) and acts on the physics through the environment model (wet grip, air temperature
//   and density, cold tyres and battery).
// - Symptoms while driving come from the wear physics (#191); the workshop's paid diagnosis shows the real faults with
//   part and labour prices, without it Gerd only has vague hints.
// - A small town map (Schwarzwald flavour, made-up names): places joined by roads; travelling is a short drive that
//   costs fuel and time.
import type { Environment, Terrain } from "../core/index.ts";
import type { Part } from "./career.ts";

// --- days, time and weather ---------------------------------------------------------------------------------------

export type WeatherKind = "dry" | "wet" | "cold" | "warm";

export interface DayWeather {
  kind: WeatherKind;
  label: string;
  /** Air temperature at 15:00 (the day's high), °C. */
  highC: number;
}

/** Start of a career day and the evening, minutes after midnight (the workshop opens at 8, closes at 20). */
export const DAY_START_MIN = 8 * 60;
export const DAY_END_MIN = 20 * 60;

/** Minutes since the career began (day 1, 0:00): for "how long ago". */
export function absMinute(w: { day: number; minute: number }): number {
  return (w.day - 1) * 24 * 60 + w.minute;
}

/**
 * The engine is warm for this long after a drive, min [S]: a small engine's coolant falls below ≈ 60 °C after about
 * half an hour standing at 10–20 °C (cool-down curves, ADAC Kaltstart-Test).
 */
export const WARM_MIN = 30;

/** Rescue (review #201): a 5 l fuel can (fuel at the career price plus the can) and a tow, € [S: ADAC tow 2026 ≈ 90–150 €]. */
export const CAN_L = 5;
export const CAN_FEE_EUR = 8;
export const TOW_EUR = 120;

/** Where each kind of race is held. */
export const VENUE = { drag: "flugplatz", vmax: "flugplatz", hill: "pass", efficiency: "huegel" } as const;

/** Small deterministic PRNG (mulberry32), one value 0 … 1 per (seed, day, salt). */
export function rand(seed: number, day: number, salt = 0): number {
  let a = (seed ^ Math.imul(day + 1, 0x9e3779b9) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  a = (a + 0x6d2b79f5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Weather of a day [S]: Black Forest valley climate (DWD normals Freudenstadt/Freiburg): rain on about a third of
 * the days, frosty clear days and hot summer days rarer. Shares: dry 40 %, wet 30 %, cold 15 %, warm 15 %; highs
 * dry 12–20 °C, wet 6–13 °C, cold −4–3 °C, warm 25–32 °C.
 */
export function weatherOf(seed: number, day: number): DayWeather {
  const r = rand(seed, day, 1);
  const t = rand(seed, day, 2);
  const lerp = (lo: number, hi: number) => Math.round(lo + (hi - lo) * t);
  if (r < 0.4) return { kind: "dry", label: "Trocken", highC: lerp(12, 20) };
  if (r < 0.7) return { kind: "wet", label: "Regen, nasse Straße", highC: lerp(6, 13) };
  if (r < 0.85) return { kind: "cold", label: "Kalt und klar", highC: lerp(-4, 3) };
  return { kind: "warm", label: "Heiß", highC: lerp(25, 32) };
}

/**
 * Air temperature at a time of day [S]: the daily cycle is close to a sine with its low near sunrise (≈ 5:00) and
 * its high at ≈ 15:00, a range of ≈ 8 K on clear days and ≈ 4 K under rain clouds (DWD, "Tagesgang der Temperatur").
 */
export function ambientAt(w: DayWeather, minute: number): number {
  const range = w.kind === "wet" ? 4 : 8;
  const h = (((minute / 60) % 24) + 24) % 24;
  const k = Math.cos(((h - 15) / 24) * 2 * Math.PI); // 1 at 15:00, −1 at 3:00
  return Math.round((w.highC - (range / 2) * (1 - k)) * 10) / 10;
}

/** Time of day as the hub shows it. */
export function timeLabel(minute: number): string {
  const h = Math.floor(minute / 60) % 24;
  const m = Math.floor(minute % 60);
  const part = h < 6 ? "Nacht" : h < 11 ? "Morgen" : h < 14 ? "Mittag" : h < 18 ? "Nachmittag" : h < 22 ? "Abend" : "Nacht";
  return `${part}, ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** The environment of the career world at a moment: the day's road and the air temperature (no setting can change it). */
export function worldEnvironment(seed: number, day: number, minute: number): Pick<Environment, "weather" | "ambientC"> {
  const w = weatherOf(seed, day);
  return { weather: w.kind === "wet" ? "wet" : "dry", ambientC: ambientAt(w, minute) };
}

/** Advances the clock; past the evening the next day starts in the morning. Returns whether a new day began. */
export function advanceClock(world: { day: number; minute: number }, minutes: number): boolean {
  world.minute += Math.max(0, minutes);
  if (world.minute < DAY_END_MIN) return false;
  world.day += 1;
  world.minute = DAY_START_MIN;
  return true;
}

// --- symptoms and diagnosis ---------------------------------------------------------------------------------------

export type SymptomId = "clutchSlip" | "noPower" | "brakeFade" | "tyreHum";

export const SYMPTOMS: Record<SymptomId, { part: Part; text: string; hint: string }> = {
  clutchSlip: { part: "clutch", text: "Drehzahl schießt hoch, aber das Auto zieht nicht mit. Riecht verbrannt.", hint: "Kupplung? Gerd hört was." },
  noPower: { part: "engine", text: "Der Motor zieht nicht richtig, irgendwas fehlt.", hint: "Motor? Klingt müde." },
  brakeFade: { part: "brakes", text: "Die Bremse wird weich, das Pedal geht tiefer.", hint: "Bremsen? Das Pedal war weich." },
  tyreHum: { part: "tyres", text: "Die Reifen brummen, das Lenkrad vibriert.", hint: "Reifen? Da brummt was." },
};

/** One frame of a drive as the symptom check needs it. */
export interface SymptomFrame {
  /** Condition per part, 0 … 1. */
  cond: Record<Part, number>;
  pedal: number;
  gear: number;
  kmh: number;
  /** Engine speed above the speed the wheels turn it at through the gear, 1/min (a slipping clutch flares). */
  slipRpm: number;
  /** Brake loss to wear and fade 0 … 1 (DrivetrainState.brakeLoss). */
  brakeLoss: number;
}

/**
 * Symptoms from the wear physics (#191) [S: workshop practice]: a worn clutch slips under full load once the car
 * rolls: the engine runs > 300 1/min above what the wheels turn it at through the gear (rpm flare) above 15 km/h;
 * a tired engine lacks power on full throttle; worn or hot pads lose brake force (brakeLoss > 15 %); old tyres hum
 * and shake at speed. Each only when the part is really worn, so a healthy car never shows one.
 */
/** Engine speed the wheels turn the engine at through a gear, 1/min: n = v / (2π·r) · 60 · i_gear · i_final. */
export function coupledRpm(kmh: number, wheelRadiusM: number, gearRatio: number, finalDrive: number): number {
  return ((kmh / 3.6) / (2 * Math.PI * wheelRadiusM)) * 60 * gearRatio * finalDrive;
}

export function symptomsOf(f: SymptomFrame): SymptomId[] {
  const out: SymptomId[] = [];
  if (f.cond.clutch < 0.6 && f.pedal > 0.85 && f.gear > 0 && f.kmh > 15 && f.slipRpm > 300) out.push("clutchSlip");
  if (f.cond.engine < 0.65 && f.pedal > 0.9 && f.gear > 0 && f.kmh > 20) out.push("noPower");
  if (f.brakeLoss > 0.15) out.push("brakeFade");
  if (f.cond.tyres < 0.35 && f.kmh > 70) out.push("tyreHum");
  return out;
}

/** Fee of the workshop's diagnosis (read-out, test drive, lift), € [S: German workshops 2026: 30–60 €]. */
export const DIAG_FEE = 40;
/** A diagnosis holds for this distance, km: then the wear has moved on. */
export const DIAG_VALID_KM = 50;

/** Labour share of a repair [S: price lists for a small car: clutch ≈ 50 %, brakes ≈ 35 %, tyres ≈ 15 %, engine ≈ 45 %]. */
export const LABOUR_SHARE: Record<Part, number> = { engine: 0.45, clutch: 0.5, tyres: 0.15, brakes: 0.35 };

export interface Fault {
  part: Part;
  severity: "leicht" | "mittel" | "schwer";
  text: string;
  partsEur: number;
  labourEur: number;
}

const FAULT_TEXT: Record<Part, [string, string, string]> = {
  engine: ["Ventile leicht verkokt", "Kompression auf zwei Zylindern zu niedrig", "Kolbenringe durch, Motor verbrennt Öl"],
  clutch: ["Kupplungsbelag angegriffen", "Kupplung rutscht unter Last", "Kupplung fast durch, Druckplatte verzogen"],
  tyres: ["Profil wird flach", "Reifen abgefahren, Profil an der Grenze", "Reifen blank, Karkasse sichtbar"],
  brakes: ["Beläge zur Hälfte runter", "Beläge dünn, Scheiben mit Riefen", "Beläge auf dem Träger, Scheiben verschlissen"],
};

/** The diagnosis: every worn part with what is wrong and its price split into parts and labour. */
export function diagnose(cond: Record<Part, number>, cost: (p: Part) => number): Fault[] {
  const out: Fault[] = [];
  for (const part of Object.keys(cond) as Part[]) {
    const total = cost(part);
    if (total <= 0) continue;
    const c = cond[part];
    const k = c >= 70 ? 0 : c >= 40 ? 1 : 2;
    const labourEur = Math.round((total * LABOUR_SHARE[part]) / 5) * 5;
    out.push({ part, severity: (["leicht", "mittel", "schwer"] as const)[k], text: FAULT_TEXT[part][k], partsEur: total - labourEur, labourEur });
  }
  return out;
}

/** Without a diagnosis: Gerd's guess per part, from what was felt on the road or how the car looks; null = nothing. */
export function vagueHint(part: Part, cond: number, felt: readonly string[]): string | null {
  const s = (Object.keys(SYMPTOMS) as SymptomId[]).find((id) => SYMPTOMS[id].part === part && felt.includes(id));
  if (s) return SYMPTOMS[s].hint;
  if (cond < 50) return { engine: "Motor? Gerd ist nicht sicher.", clutch: "Kupplung? Gerd ist nicht sicher.", tyres: "Reifen? Sehen alt aus.", brakes: "Bremsen? Gerd ist nicht sicher." }[part];
  return null;
}

export function diagnosisValid(car: { km: number; diagKm?: number }): boolean {
  return car.diagKm !== undefined && car.km - car.diagKm < DIAG_VALID_KM;
}

// --- town map -----------------------------------------------------------------------------------------------------

export type PlaceId = "werkstatt" | "tanke" | "kemper" | "flugplatz" | "pass" | "huegel" | "kunde";

export interface Place {
  id: PlaceId;
  name: string;
  what: string;
  /** Position on the map (viewBox 0 0 100 70). */
  x: number;
  y: number;
  /** Label position and anchor, placed by hand so names sit clear of the pins and of each other at 390 px. */
  label: [number, number, "start" | "middle" | "end"];
}

export const PLACES: Place[] = [
  { id: "werkstatt", name: "Heinz' Werkstatt", what: "Werkstatt, Diagnose, Tuning", x: 40, y: 38, label: [40, 45, "middle"] },
  { id: "tanke", name: "Tankstelle Talblick", what: "Tanken und Laden", x: 60, y: 50, label: [60, 57, "middle"] },
  { id: "kemper", name: "Autohaus Kemper", what: "Gebrauchte, Probefahrt", x: 22, y: 52, label: [22, 59, "middle"] },
  { id: "flugplatz", name: "Alter Flugplatz", what: "Viertelmeile, Vmax", x: 88, y: 34, label: [91, 41, "end"] },
  { id: "pass", name: "Kandelpass", what: "Bergrennen", x: 74, y: 12, label: [74, 19, "middle"] },
  { id: "huegel", name: "Höhenstraße", what: "Spritspar-Pokal", x: 14, y: 18, label: [9, 25, "start"] },
  { id: "kunde", name: "Sägewerk Dold", what: "Lieferaufträge", x: 46, y: 10, label: [46, 5, "middle"] },
];

export interface Road {
  a: PlaceId;
  b: PlaceId;
  distM: number;
  route: Terrain;
}

/** Roads of Heimbach (made up); the workshop–station road is the old 1,2 km station run. */
export const ROADS: Road[] = [
  { a: "werkstatt", b: "tanke", distM: 1200, route: "flat" },
  { a: "werkstatt", b: "kemper", distM: 900, route: "flat" },
  { a: "werkstatt", b: "kunde", distM: 1500, route: "hills" },
  { a: "werkstatt", b: "huegel", distM: 1800, route: "hills" },
  { a: "tanke", b: "flugplatz", distM: 1400, route: "flat" },
  { a: "tanke", b: "pass", distM: 2000, route: "uphill" },
  { a: "kunde", b: "pass", distM: 1600, route: "hills" },
  { a: "kemper", b: "huegel", distM: 1300, route: "hills" },
];

export function placeOf(id: string): Place | undefined {
  return PLACES.find((p) => p.id === id);
}

/** The route between two places: the shortest way over the roads (Dijkstra) and its legs. */
export function routeBetween(from: PlaceId, to: PlaceId): { distM: number; legs: Road[] } | null {
  if (from === to) return { distM: 0, legs: [] };
  const dist = new Map<PlaceId, number>([[from, 0]]);
  const prev = new Map<PlaceId, Road>();
  const open = new Set<PlaceId>(PLACES.map((p) => p.id));
  while (open.size) {
    let u: PlaceId | null = null;
    for (const p of open) if (dist.has(p) && (u === null || dist.get(p)! < dist.get(u)!)) u = p;
    if (u === null) break;
    open.delete(u);
    if (u === to) break;
    for (const r of ROADS) {
      const v = r.a === u ? r.b : r.b === u ? r.a : null;
      if (!v || !open.has(v)) continue;
      const d = dist.get(u)! + r.distM;
      if (d < (dist.get(v) ?? Infinity)) {
        dist.set(v, d);
        prev.set(v, r);
      }
    }
  }
  if (!dist.has(to)) return null;
  const legs: Road[] = [];
  for (let p: PlaceId = to; p !== from; ) {
    const r = prev.get(p)!;
    legs.unshift(r);
    p = r.a === p ? r.b : r.a;
  }
  return { distM: dist.get(to)!, legs };
}

/**
 * What a trip costs before it is driven: distance, the route of its longest leg (the drive runs on it), the minutes
 * at an average 40 km/h in town [S: urban average speed] and the fuel at the car's rated consumption.
 */
export function travelCost(from: PlaceId, to: PlaceId, lPer100: number): { distM: number; route: Terrain; minutes: number; fuelL: number } | null {
  const r = routeBetween(from, to);
  if (!r) return null;
  const longest = r.legs.reduce<Road | null>((a, b) => (!a || b.distM > a.distM ? b : a), null);
  return { distM: r.distM, route: longest?.route ?? "flat", minutes: Math.round((r.distM / 1000 / 40) * 60), fuelL: Math.round(((r.distM / 1000) * lPer100) / 100 * 100) / 100 };
}
