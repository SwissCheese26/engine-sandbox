// Career (#42): state, storage validation (v1 saves migrate), economy, dealer and the story of chapters 1–5. No DOM, so
// all of it is tested.
// Economy is "realistic but forgiving" (Arthur, #42): wear and fuel cost money, prizes depend on the place, going broke
// gives a small side job instead of game over. Prices are rough German market values 2026 [S].
import { displacementL, summarize } from "../core/index.ts";
import { libraryConfig } from "./engine-library.ts";
import { applyTuningStage, type TuningStage } from "./tuning.ts";
import { VEHICLE_LIBRARY, type LibraryCar } from "./vehicle-library.ts";
import type { RaceType } from "./career-race.ts";
import { DAY_START_MIN, SYMPTOMS, placeOf, worldEnvironment, type PlaceId } from "./career-world.ts";
import { CHAPTERS, SCENES, type Chapter, type Choice, type Objective, type Scene } from "./career-story.ts";

export const CAREER_KEY = "pruefzelle.career";
export const START_MONEY = 3000;
export const BEATER_ID = "car-citroen-c1-10";

export type Part = "engine" | "clutch" | "tyres" | "brakes";
export const PARTS: Part[] = ["engine", "clutch", "tyres", "brakes"];
export const PART_LABEL: Record<Part, string> = { engine: "Motor", clutch: "Kupplung", tyres: "Reifen", brakes: "Bremsen" };

export interface CareerCar {
  uid: string;
  carId: string;
  km: number;
  fuelL: number;
  /** Electric / plug-in car (#108): state of charge 0 … 1 (undefined = combustion, or full). */
  soc?: number;
  /** Its pack temperature, °C, as the last drive or charge left it (undefined = at the ambient temperature). */
  batteryC?: number;
  stage: TuningStage;
  /** Condition per part, % (100 = new). */
  cond: Record<Part, number>;
  /** Odometer at the last diagnosis (#199): its findings hold for DIAG_VALID_KM. */
  diagKm?: number;
  /** Symptoms felt on the road since the part was last repaired (#199, SymptomId). */
  felt?: string[];
  /** When it was last driven (absMinute of the world): the engine is warm for WARM_MIN after it (review #201). */
  warmAt?: number;
}

/** Where the player stands (#199): a place of the town map; races and jobs start and end at the workshop. */
export type CareerSpot = PlaceId;

/**
 * A drive left half-way (#199): the station run or a delivery job keeps how far it got, the time and the fuel used,
 * and goes on from there next time (also after a reload).
 */
export interface CareerTrip {
  /** "travel": a trip over the town map to `to` (the old station run is a trip to the station). */
  kind: "travel" | "job";
  jobId?: string;
  to?: PlaceId;
  /** Where a trip started: it only resumes from there (review #201). */
  from?: PlaceId;
  posM: number;
  timeS: number;
  fuelUsedL: number;
}

export interface CareerState {
  v: 3;
  /** Where the player stands (default the workshop). */
  at: CareerSpot;
  /** The career's own world (#199): seed of its weather, the day and the time of day, minutes after midnight. */
  world: { seed: number; day: number; minute: number };
  /** Trips and jobs left half-way, one per destination, each resumed at its position. */
  trips: CareerTrip[];
  money: number;
  chapter: number;
  /** Done objectives and seen scenes (ids). */
  done: string[];
  cars: CareerCar[];
  active: string;
  /** Bet on the rival race, € (0 = none). */
  bet: number;
  /** Side jobs done since the last race or delivery (the pay shrinks with each). */
  sideJobs: number;
  best: { etS: number | null; vmaxKmh: number | null; hillS: number | null; ecoPer100: number | null };
}

/** A starting car (#199): one of three worn beaters from Heinz' yard, each with its own strength and story line. */
export interface StartCar {
  id: string;
  carId: string;
  /** What it is good at, one line for the choice card. */
  pro: string;
  /** Its catch. */
  con: string;
  km: number;
  fuelL: number;
  cond: Record<Part, number>;
  /** Gerd's line about it in the intro scene. */
  gerd: string;
}

/**
 * The three beaters (Arthur, #199): the C1 is cheap and frugal, the Golf TDI balanced, the 116i rear-driven,
 * stronger and thirstier. Their wear differs, so each starts with other repairs ahead.
 */
export const START_CARS: StartCar[] = [
  {
    id: "c1", carId: BEATER_ID, pro: "billig im Unterhalt, sparsam", con: "68 PS, Kupplung fast durch", km: 214_000, fuelL: 4,
    cond: { engine: 58, clutch: 35, tyres: 25, brakes: 45 },
    gerd: "Der C1 hat 214 000 drauf. Kupplung rutscht bald, die Reifen sind steinalt. Aber er läuft und säuft nichts.",
  },
  {
    id: "golf", carId: "car-vw-golf6-tdi", pro: "ausgewogen, Drehmoment satt", con: "Bremsen und Motor müde", km: 287_000, fuelL: 6,
    cond: { engine: 50, clutch: 55, tyres: 40, brakes: 30 },
    gerd: "Heinz' alter Golf TDI. 287 000, der Motor nagelt müde und die Bremsen sind runter. Aber Diesel kostet wenig.",
  },
  {
    id: "116i", carId: "car-bmw-116i-f20", pro: "Hinterradantrieb, stärkster Motor", con: "durstig, Reifen am Ende", km: 241_000, fuelL: 5,
    cond: { engine: 62, clutch: 50, tyres: 15, brakes: 50 },
    gerd: "Der 116i schiebt von hinten, macht Spaß. Nur: Er säuft, und die Hinterreifen sind blank. Bei Nässe vorsichtig.",
  },
];

/** A new career with the chosen beater (default the C1, Arthur's #42 Schrottkarre). */
export function newCareer(startId = "c1", seed = newSeed()): CareerState {
  const s = START_CARS.find((x) => x.id === startId) ?? START_CARS[0]!;
  return {
    v: 3, at: "werkstatt", world: { seed, day: 1, minute: DAY_START_MIN }, trips: [], money: START_MONEY, chapter: 1, done: [], bet: 0, sideJobs: 0, best: { etS: null, vmaxKmh: null, hillS: null, ecoPer100: null }, active: s.id,
    cars: [{ uid: s.id, carId: s.carId, km: s.km, fuelL: s.fuelL, stage: 0, cond: { ...s.cond } }],
  };
}

/** A new world's seed: every career gets its own weather. */
export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

/** The intro scene with the chosen beater's line from Gerd (#199). */
export function introScene(c: CareerState): Scene {
  const s = SCENES.intro!;
  const k = s.lines.findIndex(([who, t]) => who === "gerd" && t.startsWith("Der C1"));
  return { ...s, lines: s.lines.map((l, i): Scene["lines"][number] => (i === k ? ["gerd", startCarOf(c).gerd] : l)) };
}

/** The starting car of a career (its first car), for the intro scene's lines. */
export function startCarOf(c: CareerState): StartCar {
  return START_CARS.find((s) => s.carId === c.cars[0]?.carId) ?? START_CARS[0]!;
}

/** One trip per destination: a place of the map, or a job by its id. */
export function tripKey(t: Pick<CareerTrip, "kind" | "jobId" | "to">): string {
  return t.kind === "job" ? `job:${t.jobId}` : `travel:${t.to}`;
}

/** The trip to a place (id = PlaceId) or of a job (id = job id). */
export function findTrip(c: CareerState, kind: CareerTrip["kind"], id?: string): CareerTrip | undefined {
  return c.trips.find((t) => tripKey(t) === tripKey({ kind, jobId: id, to: id as PlaceId }));
}

/** Keeps a trip left half-way (replaces the earlier one to the same destination). */
export function keepTrip(c: CareerState, t: CareerTrip) {
  c.trips = [...c.trips.filter((x) => tripKey(x) !== tripKey(t)), t];
}

/** Arrived: only this destination's trip is done, the others stay (review #200). */
export function clearTrip(c: CareerState, kind: CareerTrip["kind"], id?: string) {
  c.trips = c.trips.filter((x) => tripKey(x) !== tripKey({ kind, jobId: id, to: id as PlaceId }));
}

/** A resumed drive starts at least this far before its stop, so it still has to be driven up to and braked (review #200). */
export const RESUME_BEFORE_M = 200;

export function resumePos(posM: number, targetM: number): number {
  return Math.max(0, Math.min(posM, targetM - RESUME_BEFORE_M));
}

/**
 * Fixed fuel prices of the career world, €/l [S: ADAC Kraftstoffpreise, German average December 2026 rounded]; the
 * Sandbox setting does not apply (review #200).
 */
export const CAREER_FUEL_PRICE = { diesel: 1.65, petrol: 1.75 } as const;

/** Where a save that could not be read is kept before a new career overwrites it. */
export const CAREER_BACKUP_KEY = "pruefzelle.careerBackup";

function parseTrip(t: unknown): CareerTrip | undefined {
  if (!t || typeof t !== "object") return undefined;
  const x = t as Record<string, unknown>;
  const posM = num(x.posM, 0, 1e5);
  const timeS = num(x.timeS, 0, 1e5);
  const fuelUsedL = num(x.fuelUsedL, 0, 200);
  if (posM === null || timeS === null || fuelUsedL === null) return undefined;
  if (x.kind === "job") return JOBS.some((j) => j.id === x.jobId) ? { kind: "job", jobId: x.jobId as string, posM, timeS, fuelUsedL } : undefined;
  // an older half-way station run is a trip to the station
  const to = x.kind === "station" ? "tanke" : x.kind === "travel" && typeof x.to === "string" && placeOf(x.to) ? (x.to as PlaceId) : null;
  // the old station run always started at the workshop
  const from = x.kind === "station" ? "werkstatt" : typeof x.from === "string" && placeOf(x.from) ? (x.from as PlaceId) : undefined;
  return to ? { kind: "travel", to, ...(from ? { from } : {}), posM, timeS, fuelUsedL } : undefined;
}

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/**
 * Validates a stored career (trust boundary: localStorage); anything broken gives null. A v1 save (chapter 1 only)
 * migrates: the new bests start empty, and who already beat Dennis goes on in chapter 2. A v2 save (#199) keeps money,
 * progress and cars; its cars drive from factory state plus the bought parts (the Sandbox setup no longer leaks in).
 */
export function parseCareer(raw: unknown): CareerState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if ((r.v !== 1 && r.v !== 2 && r.v !== 3) || !Array.isArray(r.cars) || !Array.isArray(r.done)) return null;
  const money = num(r.money, -1e7, 1e9);
  const chapter = num(r.chapter, 1, 5);
  const bet = num(r.bet ?? 0, 0, 1e6);
  const sideJobs = num(r.sideJobs ?? 0, 0, 1e6);
  if (money === null || chapter === null || bet === null || sideJobs === null) return null;
  const cars: CareerCar[] = [];
  for (const c of r.cars as unknown[]) {
    if (!c || typeof c !== "object") return null;
    const x = c as Record<string, unknown>;
    const lib = VEHICLE_LIBRARY.find((l) => l.id === x.carId);
    const cond = (x.cond && typeof x.cond === "object" ? x.cond : {}) as Record<string, unknown>;
    const km = num(x.km, 0, 5e6);
    const fuelL = num(x.fuelL, 0, lib?.setup.tankL ?? 0);
    const stage = num(x.stage, 0, 3);
    if (!lib || typeof x.uid !== "string" || km === null || fuelL === null || stage === null || !Number.isInteger(stage)) return null;
    const cc = {} as Record<Part, number>;
    for (const p of PARTS) {
      const v = num(cond[p], 0, 100);
      if (v === null) return null;
      cc[p] = v;
    }
    const soc = x.soc === undefined ? undefined : num(x.soc, 0, 1);
    const batteryC = x.batteryC === undefined ? undefined : num(x.batteryC, -40, 80);
    if (soc === null || batteryC === null) return null;
    const diagKm = num(x.diagKm, 0, 5e6);
    const warmAt = num(x.warmAt, 0, 1e9);
    const felt = Array.isArray(x.felt) ? x.felt.filter((f): f is string => typeof f === "string" && f in SYMPTOMS) : [];
    cars.push({ uid: x.uid, carId: lib.id, km, fuelL, ...(diagKm === null ? {} : { diagKm }), ...(warmAt === null ? {} : { warmAt }), ...(felt.length ? { felt } : {}), ...(soc === undefined ? {} : { soc }), ...(batteryC === undefined ? {} : { batteryC }), stage: stage as TuningStage, cond: cc });
  }
  if (!cars.length || !cars.some((c) => c.uid === r.active)) return null;
  const best = (r.best && typeof r.best === "object" ? r.best : {}) as Record<string, unknown>;
  const done = (r.done as unknown[]).filter((d): d is string => typeof d === "string");
  // early v3 saves had one trip
  const rawTrips = Array.isArray(r.trips) ? (r.trips as unknown[]) : r.trip ? [r.trip] : [];
  const trips: CareerTrip[] = [];
  for (const t of rawTrips.map(parseTrip)) if (t && !trips.some((x) => tripKey(x) === tripKey(t))) trips.push(t);
  const w = (r.world && typeof r.world === "object" ? r.world : {}) as Record<string, unknown>;
  const seed = num(w.seed, 0, 2 ** 32);
  const day = num(w.day, 1, 1e6);
  const minute = num(w.minute, 0, 24 * 60);
  // a save without a world (v2, early v3) gets one, starting today in the morning
  const world = seed !== null && day !== null && minute !== null ? { seed: Math.floor(seed), day: Math.floor(day), minute } : { seed: newSeed(), day: 1, minute: DAY_START_MIN };
  const at: PlaceId = r.at === "station" ? "tanke" : typeof r.at === "string" && placeOf(r.at) ? (r.at as PlaceId) : "werkstatt";
  return {
    v: 3, at, world, trips, money, bet, sideJobs: Math.floor(sideJobs), cars, active: r.active as string, done,
    chapter: r.v === 1 && chapter === 1 && done.includes("rival1") ? 2 : Math.floor(chapter),
    best: { etS: num(best.etS, 0, 999), vmaxKmh: num(best.vmaxKmh, 0, 999), hillS: num(best.hillS, 0, 9999), ecoPer100: num(best.ecoPer100, 0, 99) },
  };
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

export function loadCareer(st: Store | null = store()): CareerState | null {
  const raw = st?.getItem(CAREER_KEY) ?? null;
  let c: CareerState | null = null;
  try {
    c = parseCareer(JSON.parse(raw ?? "null"));
  } catch {
    c = null;
  }
  // a save that exists but can't be read is kept aside (once) before a new career overwrites it
  if (!c && raw !== null) {
    try {
      if (st?.getItem(CAREER_BACKUP_KEY) === null) st.setItem(CAREER_BACKUP_KEY, raw);
    } catch {
      /* storage full or blocked */
    }
  }
  return c;
}

export function saveCareer(c: CareerState, st: Store | null = store()) {
  try {
    st?.setItem(CAREER_KEY, JSON.stringify(c));
  } catch {
    /* storage full or blocked: the career lives on in memory */
  }
}

export function activeCar(c: CareerState): CareerCar {
  return c.cars.find((x) => x.uid === c.active) ?? c.cars[0]!;
}

export function libOf(car: CareerCar): LibraryCar {
  return VEHICLE_LIBRARY.find((l) => l.id === car.carId)!;
}

// --- economy ------------------------------------------------------------------------------------------------------

const round5 = (x: number) => Math.round(x / 5) * 5;

/** Share of the purse for the podium (1st … 3rd). */
export const PRIZE_SHARE = [1, 0.5, 0.25];

/**
 * Prize for a place (1-based) in a field of n: the podium shares the purse, the places behind it get the entry fee
 * back (forgiving), the last place, a DNF and a red light get nothing. So driving around at the back never earns.
 */
export function prizeFor(purse: number, place: number, n: number, entry: number, finished = true): number {
  if (!finished || place < 1 || place >= n) return 0;
  const share = PRIZE_SHARE[place - 1];
  return share === undefined ? Math.min(entry, round5(purse * 0.1)) : round5(purse * share);
}

/**
 * Full price of a part (new part plus fitting) [S]: engine overhaul 1200 € + 900 €/l, clutch kit 350 € + 1,2 €/Nm,
 * four tyres by rim and width (UHP ×1,6), brake discs and pads 120 € + 0,12 €/kg.
 */
export function partPrice(part: Part, car: LibraryCar): number {
  const cfg = libraryConfig(car.engineId);
  const t = car.setup.tyre;
  const sz = t.size;
  switch (part) {
    case "engine":
      return round5(1200 + 900 * displacementL(cfg));
    case "clutch":
      return round5(350 + 1.2 * summarize(cfg).peakTorqueNm);
    case "tyres":
      return round5(4 * (sz.rimInch * 4 + sz.widthMm * 0.12) * (t.type === "uhp" || t.type === "semi-slick" || t.type === "slick" ? 1.6 : 1));
    case "brakes":
      return round5(120 + car.setup.vehicle.massKg * 0.12);
  }
}

/** Repair to 100 %: the worn share of the full price; nothing below 1 % wear. Kept dyno (chapter 4): −15 %. */
export function repairCost(part: Part, condPct: number, car: LibraryCar, discount = 0): number {
  const worn = Math.max(0, 100 - condPct);
  return worn < 1 ? 0 : Math.max(20, round5((partPrice(part, car) * worn * (1 - discount)) / 100));
}

/** Repair discount of the career: Heinz' old dyno kept in chapter 4 finds faults faster (Gerd). */
export function repairDiscount(c: CareerState): number {
  return c.done.includes("keptDyno") ? 0.15 : 0;
}

export function repairAllCost(car: CareerCar, discount = 0): number {
  return PARTS.reduce((s, p) => s + repairCost(p, car.cond[p], libOf(car), discount), 0);
}

/** Condition for the physics (issue #191): 0 … 1 per part, as App.setCondition takes it. */
export function physicsCondition(cond: Record<Part, number>): Record<Part, number> {
  return { engine: cond.engine / 100, clutch: cond.clutch / 100, tyres: cond.tyres / 100, brakes: cond.brakes / 100 };
}

/** What a run did to the car, from the simulation. */
export interface RunWear {
  km: number;
  /** Engine wear 0 … 1 accumulated in this run (EngineState.wear, limits.ts). */
  engineWear: number;
  /** Tyre wear/damage 0 … 1 added in this run (DrivetrainState.tyreWear/tyreDamage). */
  tyreWear: number;
  /** Clutch slip energy, MJ. */
  clutchMJ: number;
  /** Energy turned into heat by the service brakes, MJ. */
  brakeMJ: number;
  /** The engine was destroyed (fatal damage). */
  engineDead?: boolean;
}

/**
 * Condition after a run [S]: engine life ≈ 250 000 km (−0,0004 %/km) plus the simulated wear (1 = destroyed), tyres
 * ≈ 40 000 km plus slip wear, clutch ≈ 4,5 GJ slip energy over its life (≈ 15 kJ per normal start × 300 000 starts),
 * brake pads ≈ 600 MJ (≈ 40 000 km mixed driving).
 */
export function wearAfterRun(cond: Record<Part, number>, w: RunWear): Record<Part, number> {
  const c = (v: number) => Math.max(0, Math.min(100, v));
  return {
    engine: w.engineDead ? 0 : c(cond.engine - w.engineWear * 100 - w.km * 0.0004),
    tyres: c(cond.tyres - w.tyreWear * 100 - w.km * 0.0025),
    clutch: c(cond.clutch - (w.clutchMJ / 4500) * 100),
    brakes: c(cond.brakes - (w.brakeMJ / 600) * 100),
  };
}

/** List prices when new, € [S] (manufacturer price lists of the first model year, rounded). */
export const NEW_PRICE: Record<string, number> = {
  "car-citroen-c1-10": 9000, "car-vw-golf6-tdi": 25000, "car-audi-a1-8x-14tfsi": 21000, "car-bmw-116i-f20": 24000,
  "car-toyota-land-cruiser-120": 42000, "car-mercedes-e220d": 45000, "car-bmw-530d-e60": 50000, "car-vw-golf7-gti": 30000,
  "car-cupra-leon-st-vz-333": 52000, "car-honda-integra-dc5": 30000, "car-bmw-m3-e46": 60000, "car-subaru-impreza-sti": 40000,
  "car-nissan-skyline-r34": 60000, "car-toyota-supra-mk4": 60000, "car-chevrolet-corvette-c6": 65000, "car-bmw-m3-e92": 70000,
  "car-ferrari-458": 200000,
};

/**
 * Market value with depreciation [S]: −15 % per year from the first model year down to a floor of 12 % of the list
 * price (old cars plateau on the used market, mobile.de 2026), −0,1 % per 1000 km (at most −40 %), the condition
 * from 60 % (all worn out) to 100 %; never below the scrap value 300 €.
 */
export function carValue(car: CareerCar, year = 2026): number {
  const lib = libOf(car);
  const age = Math.max(0, year - Number.parseInt(lib.years, 10));
  const avg = PARTS.reduce((s, p) => s + car.cond[p], 0) / PARTS.length / 100;
  const v = (NEW_PRICE[lib.id] ?? 20000) * Math.max(0.12, 0.85 ** age) * (1 - Math.min(0.4, car.km / 1e6)) * (0.6 + 0.4 * avg);
  return Math.max(300, round5(v));
}

/** Fitting labour per tuning step [S]: Stage 1 software flash, Stage 2 intake/exhaust, Stage 3 cam and pistons. */
export const STAGE_LABOUR: Record<1 | 2 | 3, number> = { 1: 60, 2: 350, 3: 1200 };
/** Parts per PS gained, € [S] (tuner price lists: ≈ 30–60 €/PS for software and bolt-ons). */
export const EUR_PER_PS = 45;
const PS_PER_KW = 1000 / 735.49875;

/** Simulated peak power of an engine at a tuning stage, PS. */
export function stagePs(engineId: string, stage: TuningStage): number {
  return summarize(applyTuningStage(libraryConfig(engineId), stage).config).peakPowerKw * PS_PER_KW;
}

/** Price of a tuning step: labour plus what it gains over the step before, so price and effect match. */
export function stagePrice(engineId: string, stage: 1 | 2 | 3): number {
  const gain = Math.max(0, stagePs(engineId, stage) - stagePs(engineId, (stage - 1) as TuningStage));
  return round5(STAGE_LABOUR[stage] + gain * EUR_PER_PS);
}

/** Nebenjob: below this the side job pays out (never game over). */
export const BROKE_BELOW = 150;
export const SIDE_JOB_PAY = 120;

export function sideJobAvailable(c: CareerState): boolean {
  return c.money < BROKE_BELOW;
}

/** Side job pay halves with each one in a row (120, 60, 30 … at least 15 €); a race or delivery resets it. */
export function sideJobPay(c: CareerState): number {
  return Math.max(15, round5(SIDE_JOB_PAY / 2 ** c.sideJobs));
}

/** Only a result that earns money (more than the entry back) resets the side job pay; red lights and DNFs do not. */
export function settleSideJobs(c: CareerState, net: number) {
  if (net > 0) c.sideJobs = 0;
}

/**
 * Purse of an event: the rival duel pays once per chapter, rematches only for the bet and honour. Hill climb and
 * efficiency challenge halve with every win against the same field (it knows you now), so repeats can't be farmed.
 */
export function purseOf(c: CareerState, e: RaceEvent): number {
  if (e.rival) return e.objective && c.done.includes(e.objective) ? 0 : e.purse;
  if (e.type !== "hill" && e.type !== "efficiency") return e.purse;
  const wins = c.done.filter((d) => d === winKey(e)).length;
  return round5(e.purse / 2 ** wins);
}

const winKey = (e: RaceEvent) => `win:${e.id}`;

/** Records a win of a hill or efficiency event (halves its next purse). */
export function recordWin(c: CareerState, e: RaceEvent) {
  if (!e.rival && (e.type === "hill" || e.type === "efficiency")) c.done.push(winKey(e));
}

/** A bet never exceeds the cash. */
export function maxBet(c: CareerState, bet: number): number {
  return Math.max(0, Math.min(bet, Math.floor(c.money)));
}

/** Fuel bill, € (price per litre from the settings). */
/** Outside temperature in the career world, °C (the career drives use the sandbox default). */
export const CAREER_AMBIENT_C = 20;

/** Pack temperature to start a charging session with: as the car left it, else the ambient temperature (#108). */
export function packTempOf(car: CareerCar): number {
  return car.batteryC ?? CAREER_AMBIENT_C;
}

export function fuelCost(litres: number, pricePerL: number): number {
  return Math.round(Math.max(0, litres) * pricePerL * 100) / 100;
}

/** Delivery job pay: full pay on time and within the fuel budget, −25 % for each missed limit (forgiving). */
export function jobPay(pay: number, timeS: number, limitS: number, fuelL: number, budgetL: number): number {
  return round5(pay * (1 - (timeS > limitS ? 0.25 : 0) - (fuelL > budgetL ? 0.25 : 0)));
}

// --- story: chapters 1–5 (src/data/career-story.ts) --------------------------------------------------------------

export { CHAPTERS, SCENES, WHO, type Chapter, type Choice, type Objective, type Scene, type Who } from "./career-story.ts";

/** Chapter 1 „Die Schrottkarre“: tanken, liefern, Viertelmeile, Rivalenrennen gegen Dennis. */
export const CHAPTER1: Objective[] = CHAPTERS[0]!.objectives;

export function chapterOf(c: CareerState): Chapter {
  return CHAPTERS[Math.min(CHAPTERS.length, Math.max(1, c.chapter)) - 1]!;
}

/** The chapter an objective belongs to (1 … 5), 0 if unknown. */
function objectiveChapter(id: string): number {
  return CHAPTERS.find((ch) => ch.objectives.some((o) => o.id === id))?.n ?? 0;
}

function findObjective(id: string): Objective | undefined {
  for (const ch of CHAPTERS) for (const o of ch.objectives) if (o.id === id) return o;
  return undefined;
}

/** A scene with the lines of the flags the player has set (consequences of earlier choices). */
export function sceneFor(c: CareerState, s: Scene): Scene {
  const extra = (s.alt ?? []).filter((a) => c.done.includes(a.flag)).flatMap((a) => a.lines);
  return extra.length ? { ...s, lines: [...s.lines, ...extra] } : s;
}

/** Applies a dialogue choice: bet (at most the cash), money now, a flag for later. */
export function applyChoice(c: CareerState, ch: Choice) {
  // a flag already set means the choice was taken (double click): nothing is paid twice
  if (ch.flag && c.done.includes(ch.flag)) return;
  if (ch.bet !== undefined) c.bet = maxBet(c, ch.bet);
  if (ch.money) c.money += ch.money;
  if (ch.flag) c.done.push(ch.flag);
}

/**
 * After the chapter's last objective (the rival race): on to the next chapter, with its start effects (chapter 5:
 * Heinz' last tyres for who declined the sponsor). Returns whether the chapter changed; chapter 5 is the last.
 */
export function advanceChapter(c: CareerState): boolean {
  const ch = chapterOf(c);
  if (c.chapter >= CHAPTERS.length || !ch.objectives.every((o) => c.done.includes(o.id))) return false;
  c.chapter++;
  if (c.chapter === 5 && c.done.includes("nosponsor")) activeCar(c).cond.tyres = 100;
  return true;
}

/** The chapter's intro scene if not seen yet (a migrated v1 save, or the chapter just began); chapter 1 starts with it. */
export function pendingIntro(c: CareerState): string | null {
  const ch = chapterOf(c);
  return ch.n > 1 && ch.intro && !c.done.includes(`seen:${ch.intro}`) ? ch.intro : null;
}

export function markIntroSeen(c: CareerState) {
  const id = pendingIntro(c);
  if (id) c.done.push(`seen:${id}`);
}

/** The season is over: the finale is won (free play goes on). */
export function seasonDone(c: CareerState): boolean {
  return c.done.includes("rival5");
}

/** Light goals of the current chapter with progress (no grind: each is reached on the way). */
export function chapterGoals(c: CareerState): { label: string; done: boolean; progress: string }[] {
  const has = (id: string) => c.done.includes(id);
  const g = (label: string, id: string, yes = "erledigt") => ({ label, done: has(id), progress: has(id) ? yes : "offen" });
  const de = (v: number, d = 2) => v.toFixed(d).replace(".", ",");
  switch (c.chapter) {
    case 2:
      return [g("Bergrennen ohne Strafsekunde", "hillClean", "sauber gefahren"), g("Probefahrt gemacht", "test2"), g("Dennis am Berg geschlagen", "rival2", "geschlagen")];
    case 3: {
      const e = c.best.ecoPer100;
      return [
        { label: "Spritspar-Pokal unter 3,5 l/100 km", done: e !== null && e < 3.5, progress: e === null ? "noch kein Lauf" : `Bestwert ${de(e)} l/100 km` },
        g("Spritspar-Pokal gefahren", "eco3"), g("Dennis beim Verbrauch geschlagen", "rival3", "geschlagen"),
      ];
    }
    case 4:
      return [g("Passabfahrt pünktlich geliefert", "job4ontime"), g("Bankrückstand beglichen", "bank4"), g("Nachtduell gewonnen", "rival4", "gewonnen")];
    case 5:
      return [g("Qualifikation auf dem Podium", "quali5", "qualifiziert"), g("Saisonfinale gewonnen", "rival5", "Pokal!")];
  }
  const et = c.best.etS;
  return [
    { label: "Viertelmeile unter 19,5 s", done: et !== null && et < 19.5, progress: et === null ? "noch keine Zeit" : `Bestzeit ${de(et)} s` },
    g("Ersten Lieferauftrag erledigt", "job1"),
    g("Dennis schlagen", "rival1", "geschlagen"),
  ];
}

/** Objectives currently open (their chapter reached, their prerequisite done, themselves not yet). */
export function openObjectives(c: CareerState): Objective[] {
  return chapterOf(c).objectives.filter((o) => !c.done.includes(o.id) && (!o.after || c.done.includes(o.after)));
}

export function unlocked(c: CareerState, id: string): boolean {
  const o = findObjective(id);
  return !!o && objectiveChapter(id) <= c.chapter && (!o.after || c.done.includes(o.after));
}

/** Tuning stages by chapter (unlocks): Stage 1 from the start, Stage 2 from chapter 2, Stage 3 from chapter 4. */
export const STAGE_CHAPTER: Record<1 | 2 | 3, number> = { 1: 1, 2: 2, 3: 4 };

// --- events -------------------------------------------------------------------------------------------------------

export interface RaceEvent {
  id: string;
  type: RaceType;
  title: string;
  where: string;
  purse: number;
  entry: number;
  /** From this chapter on (default 1). */
  chapter?: number;
  /** Hill climb: distance, m (default HILL_DIST_M). */
  distM?: number;
  /** Wet road (chapter 5 qualifying). */
  surface?: "wet";
  /** Heads-up against the rival (one opponent with an index handicap start). */
  rival?: { name: string; carId: string; reactionS: number; shiftShare: number; ecoKmh?: number };
  /** Objective this event fulfils. */
  objective?: string;
  /** The objective needs at least this place (default: finished; a rival race: won). */
  needPlace?: number;
}

const DENNIS = { name: "Dennis", reactionS: 0.32, shiftShare: 0.95 };

export const EVENTS: RaceEvent[] = [
  { id: "drag1", type: "drag", title: "Freitagabend-Viertelmeile", where: "Alter Flugplatz, Index-Klasse", purse: 300, entry: 30, objective: "drag1" },
  { id: "vmax1", type: "vmax", title: "Vmax auf der Startbahn", where: "Alter Flugplatz, 3 km Gerade, Index-Klasse", purse: 240, entry: 30 },
  {
    id: "rival1", type: "drag", title: "Duell gegen Dennis", where: "Alter Flugplatz, Viertelmeile, Vorgabe nach Index", purse: 250, entry: 0,
    rival: { ...DENNIS, carId: "car-vw-golf6-tdi" }, objective: "rival1",
  },
  { id: "hill2", type: "hill", chapter: 2, title: "Bergrennen-Training", where: "Alpenpass, 6 km, 6 Kurven, Index-Klasse", purse: 400, entry: 40, objective: "hill2" },
  {
    id: "rival2", type: "hill", chapter: 2, title: "Dennis am Berg", where: "Alpenpass, 6 km, Zeit nach Index", purse: 350, entry: 0,
    rival: { ...DENNIS, carId: "car-vw-golf6-tdi" }, objective: "rival2",
  },
  { id: "eco3", type: "efficiency", chapter: 3, title: "Spritspar-Pokal", where: "Mittelgebirge, 6 km, Zeitlimit 7:10 min", purse: 300, entry: 20, objective: "eco3" },
  {
    id: "rival3", type: "efficiency", chapter: 3, title: "Verbrauchsduell gegen Dennis", where: "Mittelgebirge, 6 km, echte Liter", purse: 300, entry: 0,
    rival: { ...DENNIS, carId: "car-vw-golf6-tdi", ecoKmh: 62 }, objective: "rival3",
  },
  {
    id: "rival4", type: "vmax", chapter: 4, title: "Nachtduell auf der Startbahn", where: "Alter Flugplatz, 3 km, nachts, Index", purse: 500, entry: 0,
    rival: { ...DENNIS, carId: "car-bmw-530d-e60" }, objective: "rival4",
  },
  { id: "quali5", type: "hill", chapter: 5, surface: "wet", title: "Qualifikation im Regen", where: "Alpenpass, 6 km, nass, Podium nötig", purse: 500, entry: 50, objective: "quali5", needPlace: 3 },
  {
    id: "rival5", type: "hill", chapter: 5, distM: 7500, title: "Saisonfinale Alpenpass", where: "Alpenpass, 7,5 km über die Passhöhe, Index", purse: 2000, entry: 0,
    rival: { name: "Dennis", carId: "car-vw-golf7-gti", reactionS: 0.25, shiftShare: 0.97 }, objective: "rival5",
  },
];

/**
 * A race under the day's weather (review #201): on a wet day it is a wet race for the player, the opponents' runs
 * and the index times alike; the rain qualifying of chapter 5 is wet anyway.
 */
export function raceToday(e: RaceEvent, world: { seed: number; day: number; minute: number }): RaceEvent {
  return e.surface || worldEnvironment(world.seed, world.day, world.minute).weather !== "wet" ? e : { ...e, surface: "wet" };
}

/** Events the player can enter now: from their chapter on; Vmax once the first job paid, the others after their objective's prerequisite. */
export function eventOpen(c: CareerState, e: RaceEvent): boolean {
  if ((e.chapter ?? 1) > c.chapter) return false;
  if (e.objective) return unlocked(c, e.objective);
  return c.done.includes("job1");
}

/** Whether a result fulfils the event's objective. */
export function objectiveMet(e: RaceEvent, finished: boolean, place: number): boolean {
  if (!finished) return false;
  if (e.rival) return place === 1;
  return place <= (e.needPlace ?? 99);
}

/** Delivery job of chapter 1: Ersatzteile über 4 km Mittelgebirge, stop at the customer. */
export const JOB1 = { id: "job1", title: "Ersatzteile zu Autohaus Kemper", route: "hills" as const, distM: 4000, limitS: 300, budgetL: 0.5, pay: 220 };
/** Delivery job of chapter 4: cheese from the alp, 3 km down the 8 % ramp ("Berg runter"), the brakes get hot. */
export const JOB4 = { id: "job4", title: "Käse von der Alm", route: "downhill" as const, distM: 3000, limitS: 240, budgetL: 0.3, pay: 320 };
export const JOBS = [JOB1, JOB4];
export type Job = (typeof JOBS)[number];

/** Jobs on offer: Gerd's delivery always, the alp from chapter 4. */
export function jobsOpen(c: CareerState): Job[] {
  return c.chapter >= 4 ? [JOB1, JOB4] : [JOB1];
}

/** The filling station: 1,2 km down the road, stop at the pump. */
export const STATION_M = 1200;
/** Stop window around a target: ± m and below km/h. */
// ± 75 m (#199): a stop in front of the next house counts; 40 m was missed often without a word
export const STOP_WINDOW = { m: 75, kmh: 3 };

export function atStop(posM: number, kmh: number, targetM: number): boolean {
  return Math.abs(posM - targetM) <= STOP_WINDOW.m && kmh < STOP_WINDOW.kmh;
}

/**
 * Where the stop is, near it (#199, "wenn ich liefere, passiert nichts"): the last 150 m and an overshoot used to say
 * only "anhalten!", so a stop 60 m short or past the door did nothing without a word. Now the metres always show.
 */
export function stopHint(posM: number, targetM: number, what: string): string {
  const left = targetM - posM;
  const m = (v: number) => Math.round(v).toLocaleString("de-DE");
  if (Math.abs(left) <= STOP_WINDOW.m) return `${what}: hier anhalten!`;
  if (left > 0) return `${what} in ${m(left)} m: anhalten, wenn du da bist`;
  return `${m(-left)} m zu weit: Rückwärtsgang und zurück, oder einmal um den Block`;
}

// --- car dealer (Autohaus Kemper) -----------------------------------------------------------------------------------

export interface StockCar {
  id: string;
  carId: string;
  km: number;
  cond: Record<Part, number>;
  /** In stock from this chapter on. */
  chapter: number;
}

const sc = (id: string, carId: string, km: number, e: number, c: number, t: number, b: number, chapter: number): StockCar => ({ id, carId, km, chapter, cond: { engine: e, clutch: c, tyres: t, brakes: b } });

/** Used cars of the dealer by chapter (fixed, so every career sees the same stock). */
export const DEALER_STOCK: StockCar[] = [
  sc("s-golf6", "car-vw-golf6-tdi", 248_000, 72, 60, 55, 65, 1),
  sc("s-116i", "car-bmw-116i-f20", 182_000, 80, 70, 60, 70, 1),
  sc("s-a1", "car-audi-a1-8x-14tfsi", 140_000, 85, 80, 70, 75, 2),
  sc("s-dc5", "car-honda-integra-dc5", 190_000, 70, 65, 50, 60, 2),
  sc("s-e220d", "car-mercedes-e220d", 210_000, 85, 85, 80, 85, 3),
  sc("s-lc120", "car-toyota-land-cruiser-120", 300_000, 65, 55, 60, 60, 3),
  sc("s-gti", "car-vw-golf7-gti", 120_000, 90, 85, 80, 85, 4),
  sc("s-530d", "car-bmw-530d-e60", 280_000, 70, 60, 65, 60, 4),
  sc("s-sti", "car-subaru-impreza-sti", 150_000, 80, 70, 60, 70, 4),
  sc("s-m3e46", "car-bmw-m3-e46", 160_000, 75, 70, 60, 70, 5),
  sc("s-m3e92", "car-bmw-m3-e92", 110_000, 90, 85, 80, 85, 5),
  sc("s-c6", "car-chevrolet-corvette-c6", 90_000, 90, 90, 80, 85, 5),
];

/** Dealer margins [S]: sells at market value +20 % (margin, preparation, warranty), buys at −25 % (trade-in). */
export const DEALER_SELL = 1.2;
export const DEALER_BUY = 0.75;

export function stockAsCar(s: StockCar): CareerCar {
  return { uid: s.id, carId: s.carId, km: s.km, fuelL: 10, stage: 0, cond: { ...s.cond } };
}

/** On offer: chapter reached, not bought yet (each car once: restoring and selling earns, but never in a loop). */
export function dealerStock(c: CareerState): StockCar[] {
  return DEALER_STOCK.filter((s) => s.chapter <= c.chapter && !c.done.includes(`buy:${s.id}`));
}

export function buyPrice(s: StockCar): number {
  return round5(carValue(stockAsCar(s)) * DEALER_SELL);
}

export function sellPrice(car: CareerCar): number {
  return round5(carValue(car) * DEALER_BUY);
}

/** Buys a stock car (it becomes the active one); false without the money or when it is gone. */
export function buyCar(c: CareerState, s: StockCar): boolean {
  const price = buyPrice(s);
  if (c.money < price || !dealerStock(c).includes(s)) return false;
  c.money -= price;
  c.cars.push(stockAsCar(s));
  c.done.push(`buy:${s.id}`);
  c.active = s.id;
  return true;
}

/** Sells one of the player's cars (never the last one); the active car moves on to another one. */
export function sellCar(c: CareerState, uid: string): number {
  const car = c.cars.find((x) => x.uid === uid);
  if (!car || c.cars.length < 2) return 0;
  const price = sellPrice(car);
  c.money += price;
  c.cars = c.cars.filter((x) => x !== car);
  if (c.active === uid) c.active = c.cars[0]!.uid;
  return price;
}

/** The dealer's test drive: 1,5 km on the flat, the stock car as it is (its wear acts on the physics, #191). */
export const TEST_DRIVE = { route: "flat" as const, distM: 1500 };
