// Career (#42, v1): state, storage validation, economy and the story of chapter 1. No DOM, so all of it is tested.
// Economy is "realistic but forgiving" (Arthur, #42): wear and fuel cost money, prizes depend on the place, going broke
// gives a small side job instead of game over. Prices are rough German market values 2026 [S].
import { displacementL, summarize } from "../core/index.ts";
import { libraryConfig } from "./engine-library.ts";
import { applyTuningStage, type TuningStage } from "./tuning.ts";
import { VEHICLE_LIBRARY, type LibraryCar } from "./vehicle-library.ts";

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
}

export interface CareerState {
  v: 1;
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
  best: { etS: number | null; vmaxKmh: number | null };
}

/** The beater (Arthur, #42): the late uncle's C1 with 214 000 km, tired engine, slipping clutch, old tyres. */
export function newCareer(): CareerState {
  return {
    v: 1, money: START_MONEY, chapter: 1, done: [], bet: 0, sideJobs: 0, best: { etS: null, vmaxKmh: null }, active: "c1",
    cars: [{ uid: "c1", carId: BEATER_ID, km: 214_000, fuelL: 4, stage: 0, cond: { engine: 58, clutch: 35, tyres: 25, brakes: 45 } }],
  };
}

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/** Validates a stored career (trust boundary: localStorage); anything broken gives null. */
export function parseCareer(raw: unknown): CareerState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || !Array.isArray(r.cars) || !Array.isArray(r.done)) return null;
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
    cars.push({ uid: x.uid, carId: lib.id, km, fuelL, ...(soc === undefined ? {} : { soc }), ...(batteryC === undefined ? {} : { batteryC }), stage: stage as TuningStage, cond: cc });
  }
  if (!cars.length || !cars.some((c) => c.uid === r.active)) return null;
  const best = (r.best && typeof r.best === "object" ? r.best : {}) as Record<string, unknown>;
  return {
    v: 1, money, chapter, bet, sideJobs: Math.floor(sideJobs), cars, active: r.active as string,
    done: (r.done as unknown[]).filter((d): d is string => typeof d === "string"),
    best: { etS: num(best.etS, 0, 999), vmaxKmh: num(best.vmaxKmh, 0, 999) },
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
  try {
    return parseCareer(JSON.parse(st?.getItem(CAREER_KEY) ?? "null"));
  } catch {
    return null;
  }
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

/** Repair to 100 %: the worn share of the full price; nothing below 1 % wear. */
export function repairCost(part: Part, condPct: number, car: LibraryCar): number {
  const worn = Math.max(0, 100 - condPct);
  return worn < 1 ? 0 : Math.max(20, round5((partPrice(part, car) * worn) / 100));
}

export function repairAllCost(car: CareerCar): number {
  return PARTS.reduce((s, p) => s + repairCost(p, car.cond[p], libOf(car)), 0);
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
 * Market value with depreciation [S]: −15 % per year from the first model year, −0,1 % per 1000 km (at most −40 %),
 * the condition from 60 % (all worn out) to 100 %; never below the scrap value 300 €.
 */
export function carValue(car: CareerCar, year = 2026): number {
  const lib = libOf(car);
  const age = Math.max(0, year - Number.parseInt(lib.years, 10));
  const avg = PARTS.reduce((s, p) => s + car.cond[p], 0) / PARTS.length / 100;
  const v = (NEW_PRICE[lib.id] ?? 20000) * 0.85 ** age * (1 - Math.min(0.4, car.km / 1e6)) * (0.6 + 0.4 * avg);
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

/** Purse of an event: the rival duel pays once per chapter, rematches only for the bet and honour. */
export function purseOf(c: CareerState, e: RaceEvent): number {
  return e.rival && e.objective && c.done.includes(e.objective) ? 0 : e.purse;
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

// --- story, chapter 1 ----------------------------------------------------------------------------------------------

export type Who = "gerd" | "dennis" | "you" | "brief";
export const WHO: Record<Who, string> = { gerd: "Gerd", dennis: "Dennis", you: "Du", brief: "Brief vom Notar" };

export interface Choice {
  label: string;
  /** Bet on the rival race, €. */
  bet?: number;
  reply: string;
}

export interface Scene {
  id: string;
  lines: [Who, string][];
  choices?: Choice[];
}

export const SCENES: Record<string, Scene> = {
  intro: {
    id: "intro",
    lines: [
      ["brief", "Ihr Onkel Heinz hinterlässt Ihnen seine Werkstatt in Heimbach, einen Citroën C1 und 3000 €."],
      ["gerd", "Du bist also der Neffe. Ich bin Gerd, von nebenan. Heinz und ich haben 30 Jahre Motoren gemacht."],
      ["gerd", "Der C1 hat 214 000 drauf. Kupplung rutscht bald, die Reifen sind steinalt. Aber er läuft."],
      ["dennis", "Ey, ist das die Karre vom alten Heinz? Damit willst du zum Alpenpass-Finale? Viel Spaß."],
      ["gerd", "Das war Dennis von der Nightline-Crew. Lass ihn reden. Erst mal: Der Tank ist fast leer."],
    ],
  },
  tanked: { id: "tanked", lines: [["gerd", "Voll. Jetzt verdienst du dir das Geld zurück: Ich hab einen Lieferauftrag für dich."]] },
  jobbed: {
    id: "jobbed",
    lines: [
      ["gerd", "Sauber geliefert. Freitagabend ist Viertelmeile am alten Flugplatz."],
      ["gerd", "Dort fährt jeder gegen seinen Index, also gegen die Bestzeit seines eigenen Modells. Mit dem C1 hast du eine Chance."],
    ],
  },
  dragged: {
    id: "dragged",
    lines: [
      ["dennis", "Nicht schlecht für 'ne Nähmaschine. Du gegen mich, Golf TDI gegen C1. Du kriegst die Vorgabe nach Index."],
      ["dennis", "Und damit es weh tut: Wetten wir?"],
    ],
    choices: [
      { label: "Keine Wette", bet: 0, reply: "Feigling. Na gut, nur um die Ehre." },
      { label: "200 € Wette", bet: 200, reply: "200. Abgemacht." },
      { label: "500 € Wette", bet: 500, reply: "Oho, der Neffe hat Mut. 500!" },
    ],
  },
  rivalWon: {
    id: "rivalWon",
    lines: [
      ["dennis", "… Zufall. Das war Zufall."],
      ["gerd", "Heinz hätte gelacht. Kapitel 1 geschafft. Das Alpenpass-Finale ist noch weit, aber jetzt nimmt dich keiner mehr aus."],
    ],
  },
  rivalLost: {
    id: "rivalLost",
    lines: [
      ["dennis", "Sag ich doch. Komm wieder, wenn die Kiste mehr als einen Hamster hat."],
      ["gerd", "Kopf hoch. Reaktion und Schaltpunkt entscheiden beim Index. Repariere, übe, fahr nochmal gegen ihn."],
    ],
  },
};

export interface Objective {
  id: string;
  title: string;
  /** What has to be done before (ids in `done`). */
  after?: string;
  /** Scene shown when it is done. */
  scene?: string;
}

/** Chapter 1 „Die Schrottkarre“: tanken, liefern, Viertelmeile, Rivalenrennen gegen Dennis. */
export const CHAPTER1: Objective[] = [
  { id: "tank1", title: "Zur Tankstelle fahren und volltanken", scene: "tanked" },
  { id: "job1", title: "Lieferauftrag für Gerd fahren", after: "tank1", scene: "jobbed" },
  { id: "drag1", title: "Freitagabend-Viertelmeile fahren", after: "job1", scene: "dragged" },
  { id: "rival1", title: "Dennis im Viertelmeilen-Duell schlagen", after: "drag1" },
];

/** Light goals of chapter 1 with progress (no grind). */
export function chapterGoals(c: CareerState): { label: string; done: boolean; progress: string }[] {
  const et = c.best.etS;
  return [
    { label: "Viertelmeile unter 19,5 s", done: et !== null && et < 19.5, progress: et === null ? "noch keine Zeit" : `Bestzeit ${et.toFixed(2).replace(".", ",")} s` },
    { label: "Ersten Lieferauftrag erledigt", done: c.done.includes("job1"), progress: c.done.includes("job1") ? "erledigt" : "offen" },
    { label: "Dennis schlagen", done: c.done.includes("rival1"), progress: c.done.includes("rival1") ? "geschlagen" : "offen" },
  ];
}

/** Objectives currently open (their prerequisite done, themselves not yet). */
export function openObjectives(c: CareerState): Objective[] {
  return CHAPTER1.filter((o) => !c.done.includes(o.id) && (!o.after || c.done.includes(o.after)));
}

export function unlocked(c: CareerState, id: string): boolean {
  const o = CHAPTER1.find((x) => x.id === id);
  return !!o && (!o.after || c.done.includes(o.after));
}

// --- events -------------------------------------------------------------------------------------------------------

export interface RaceEvent {
  id: string;
  type: "drag" | "vmax";
  title: string;
  where: string;
  purse: number;
  entry: number;
  /** Heads-up against the rival (one opponent with an index handicap start). */
  rival?: { name: string; carId: string; reactionS: number; shiftShare: number };
  /** Objective this event fulfils. */
  objective?: string;
}

export const EVENTS: RaceEvent[] = [
  { id: "drag1", type: "drag", title: "Freitagabend-Viertelmeile", where: "Alter Flugplatz, Index-Klasse", purse: 300, entry: 30, objective: "drag1" },
  { id: "vmax1", type: "vmax", title: "Vmax auf der Startbahn", where: "Alter Flugplatz, 3 km Gerade, Index-Klasse", purse: 240, entry: 30 },
  {
    id: "rival1", type: "drag", title: "Duell gegen Dennis", where: "Alter Flugplatz, Viertelmeile, Vorgabe nach Index", purse: 250, entry: 0,
    rival: { name: "Dennis", carId: "car-vw-golf6-tdi", reactionS: 0.32, shiftShare: 0.95 }, objective: "rival1",
  },
];

/** Events the player can enter now: Vmax once the first job paid, the others after their objective's prerequisite. */
export function eventOpen(c: CareerState, e: RaceEvent): boolean {
  if (e.objective) return unlocked(c, e.objective);
  return c.done.includes("job1");
}

/** Delivery job of chapter 1: Ersatzteile über 4 km Mittelgebirge, stop at the customer. */
export const JOB1 = { id: "job1", title: "Ersatzteile zu Autohaus Kemper", route: "hills" as const, distM: 4000, limitS: 300, budgetL: 0.5, pay: 220 };
/** The filling station: 1,2 km down the road, stop at the pump. */
export const STATION_M = 1200;
/** Stop window around a target: ± m and below km/h. */
export const STOP_WINDOW = { m: 40, kmh: 3 };

export function atStop(posM: number, kmh: number, targetM: number): boolean {
  return Math.abs(posM - targetM) <= STOP_WINDOW.m && kmh < STOP_WINDOW.kmh;
}
