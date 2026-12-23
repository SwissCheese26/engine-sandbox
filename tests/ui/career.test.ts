// Karriere (#42, v1): economy, storage validation, opponents and race timing.
import { expect, test } from "bun:test";
import {
  BEATER_ID, CAREER_KEY, EVENTS, START_MONEY, activeCar, maxBet, purseOf, settleSideJobs, sideJobPay, stagePrice, stagePs, atStop, carValue, fuelCost, jobPay, libOf, loadCareer, newCareer, openObjectives,
  CAREER_AMBIENT_C, packTempOf, parseCareer, partPrice, prizeFor, repairAllCost, repairCost, saveCareer, sideJobAvailable, wearAfterRun,
} from "../../src/data/career.ts";
import { DragTimer, QUARTER_M, SIXTY_FT_M, ROLLOUT_M, TRAP_M, botRun, dragScore, opponentEntries, opponentsFor, rank, vmaxScore } from "../../src/data/career-race.ts";
import { libraryCar } from "../../src/data/vehicle-library.ts";

test("new career: the beater, little money, chapter 1 starts at the pump", () => {
  const c = newCareer();
  const car = activeCar(c);
  expect(c.money).toBe(START_MONEY);
  expect(car.carId).toBe(BEATER_ID);
  expect(car.km).toBeGreaterThan(150_000);
  expect(car.cond.tyres).toBeLessThan(50);
  expect(car.cond.engine).toBeLessThan(100);
  expect(openObjectives(c).map((o) => o.id)).toEqual(["tank1"]);
});

test("prizes: podium shares the purse, behind it at most the entry back, last place and DNF nothing", () => {
  expect(prizeFor(300, 1, 5, 30)).toBe(300);
  expect(prizeFor(300, 2, 5, 30)).toBe(150);
  expect(prizeFor(300, 3, 5, 30)).toBe(75);
  expect(prizeFor(300, 4, 5, 30)).toBe(30);
  expect(prizeFor(300, 5, 5, 30)).toBe(0);
  expect(prizeFor(300, 1, 5, 30, false)).toBe(0);
  for (let p = 4; p <= 6; p++) expect(prizeFor(300, p, 6, 30)).toBeLessThanOrEqual(30);
});

test("no endless money: the duel pays once, bets never exceed the cash, side jobs shrink", () => {
  const c = newCareer();
  const duel = EVENTS.find((e) => e.rival)!;
  expect(purseOf(c, duel)).toBe(duel.purse);
  c.done.push(duel.objective!);
  expect(purseOf(c, duel)).toBe(0);
  c.money = 120;
  expect(maxBet(c, 500)).toBe(120);
  c.money = 20;
  let sum = 0;
  for (let i = 0; i < 20; i++, c.sideJobs++) sum += sideJobPay(c);
  expect(sideJobPay({ ...c, sideJobs: 0 })).toBe(120);
  expect(sideJobPay({ ...c, sideJobs: 1 })).toBe(60);
  // 20 side jobs in a row: less than one podium
  expect(sum).toBeLessThan(600);
});

test("side job pay resets only after a result that earns money", () => {
  const c = newCareer();
  c.sideJobs = 3;
  settleSideJobs(c, 0); // red light in the free rematch, or the entry back
  settleSideJobs(c, -30); // DNF: entry lost
  expect(c.sideJobs).toBe(3);
  expect(sideJobPay(c)).toBe(15);
  settleSideJobs(c, 45); // a podium or a delivery
  expect(c.sideJobs).toBe(0);
  expect(sideJobPay(c)).toBe(120);
});

test("tuning price matches the effect: a step that gains nothing is cheap", () => {
  const c1 = libraryCar(BEATER_ID);
  const gain1 = stagePs(c1.engineId, 1) - stagePs(c1.engineId, 0);
  expect(gain1).toBeLessThan(3);
  expect(stagePrice(c1.engineId, 1)).toBeLessThanOrEqual(100);
  expect(stagePs(c1.engineId, 2)).toBeGreaterThan(stagePs(c1.engineId, 1) + 3);
  expect(stagePrice(c1.engineId, 2)).toBeGreaterThan(stagePrice(c1.engineId, 1));
  // a turbo diesel gains much more from software, and pays for it
  const tdi = libraryCar("car-vw-golf6-tdi");
  expect(stagePrice(tdi.engineId, 1)).toBeGreaterThan(stagePrice(c1.engineId, 1) * 5);
});

test("grinding the Friday quarter mile with the beater is not strongly positive", () => {
  const c1 = libraryCar(BEATER_ID);
  const e = EVENTS.find((x) => x.id === "drag1")!;
  const run = botRun(c1.setup, c1.engineId, { distM: QUARTER_M });
  const field = opponentEntries(BEATER_ID, e.id, "drag");
  const net = (humanRt: number) => {
    const drag = { ...run.drag!, reactionS: run.drag!.reactionS + humanRt };
    const me = { name: "Du", carName: "", score: dragScore(drag, run.drag!.etS), player: true };
    const all = rank([me, ...field], "drag");
    const place = all.indexOf(me) + 1;
    // fuel for the run and the way there (≈ 0,15 l at 1,75 €/l) and the wear of a launch (> 0)
    return prizeFor(e.purse, place, all.length, e.entry) - e.entry - fuelCost(0.15, 1.75) - 1;
  };
  // a typical human reaction (0,35 s) with a perfect shift: no profit; a great one (0,2 s) earns, but less than the purse
  expect(net(0.35)).toBeLessThanOrEqual(0);
  expect(net(0.2)).toBeLessThan(e.purse);
  // a red light or a DNF costs the entry
  expect(prizeFor(e.purse, 1, 5, e.entry, false) - e.entry).toBeLessThan(0);
});

test("repair costs follow the wear, full price at 0 %", () => {
  const lib = libraryCar(BEATER_ID);
  for (const p of ["engine", "clutch", "tyres", "brakes"] as const) {
    expect(repairCost(p, 100, lib)).toBe(0);
    expect(repairCost(p, 0, lib)).toBe(partPrice(p, lib));
    expect(repairCost(p, 50, lib)).toBeLessThan(repairCost(p, 20, lib));
  }
  // a C1 engine overhaul is cheaper than a 3-litre's
  expect(partPrice("engine", lib)).toBeLessThan(partPrice("engine", libraryCar("car-bmw-530d-e60")));
  expect(repairAllCost(activeCar(newCareer()))).toBeGreaterThan(0);
});

test("wear from a run lowers the condition, a dead engine is 0 %", () => {
  const cond = { engine: 80, clutch: 80, tyres: 80, brakes: 80 };
  const w = wearAfterRun(cond, { km: 10, engineWear: 0.01, tyreWear: 0.05, clutchMJ: 45, brakeMJ: 6 });
  expect(w.engine).toBeCloseTo(80 - 1 - 0.004, 6);
  expect(w.tyres).toBeCloseTo(80 - 5 - 0.025, 6);
  expect(w.clutch).toBeCloseTo(79, 6);
  expect(w.brakes).toBeCloseTo(79, 6);
  expect(wearAfterRun(cond, { km: 0, engineWear: 0, tyreWear: 0, clutchMJ: 0, brakeMJ: 0, engineDead: true }).engine).toBe(0);
  expect(wearAfterRun(cond, { km: 0, engineWear: 5, tyreWear: 5, clutchMJ: 1e6, brakeMJ: 1e6 }).tyres).toBe(0);
});

test("depreciation: older, more km and worse condition are worth less, never below scrap", () => {
  const car = { uid: "x", carId: "car-vw-golf7-gti", km: 50_000, fuelL: 10, stage: 0 as const, cond: { engine: 100, clutch: 100, tyres: 100, brakes: 100 } };
  const v = carValue(car, 2026);
  expect(carValue(car, 2028)).toBeLessThan(v);
  expect(carValue({ ...car, km: 250_000 }, 2026)).toBeLessThan(v);
  expect(carValue({ ...car, cond: { engine: 10, clutch: 10, tyres: 10, brakes: 10 } }, 2026)).toBeLessThan(v);
  // the beater: a few hundred euros (old cars plateau at 12 % of the list price)
  expect(carValue(activeCar(newCareer()), 2026)).toBeLessThan(1000);
});

test("going broke gives the side job, fuel and job pay", () => {
  const c = newCareer();
  expect(sideJobAvailable(c)).toBe(false);
  c.money = 20;
  expect(sideJobAvailable(c)).toBe(true);
  expect(fuelCost(10, 1.75)).toBe(17.5);
  expect(jobPay(220, 200, 300, 0.4, 0.5)).toBe(220);
  expect(jobPay(220, 400, 300, 0.4, 0.5)).toBe(165);
  expect(jobPay(220, 400, 300, 0.6, 0.5)).toBe(110);
  expect(atStop(1210, 2, 1200)).toBe(true);
  expect(atStop(1250, 2, 1200)).toBe(true);
  expect(atStop(1290, 2, 1200)).toBe(false);
  expect(atStop(1200, 10, 1200)).toBe(false);
});

test("storage is validated: round trip, broken data is rejected", () => {
  const mem = new Map<string, string>();
  const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  const c = newCareer();
  c.done.push("tank1");
  saveCareer(c, st);
  expect(mem.has(CAREER_KEY)).toBe(true);
  expect(loadCareer(st)).toEqual(c);
  const bad = (f: (x: any) => void) => {
    const x = structuredClone(c) as any;
    f(x);
    return parseCareer(x);
  };
  expect(bad((x) => (x.v = 4))).toBeNull();
  expect(bad((x) => (x.money = "viel"))).toBeNull();
  expect(bad((x) => (x.cars[0].carId = "car-unbekannt"))).toBeNull();
  expect(bad((x) => (x.cars[0].fuelL = 999))).toBeNull();
  expect(bad((x) => (x.cars[0].cond.engine = 120))).toBeNull();
  expect(bad((x) => (x.cars[0].stage = 1.5))).toBeNull();
  expect(bad((x) => (x.active = "nope"))).toBeNull();
  mem.set(CAREER_KEY, "{kaputt");
  expect(loadCareer(st)).toBeNull();
  expect(libOf(activeCar(c)).id).toBe(BEATER_ID);
});

test("drag timer: reaction, 60 ft, ET and trap from a constant acceleration", () => {
  const a = 5; // m/s²
  const delay = 0.3; // car starts moving 0.3 s after green
  const t = new DragTimer();
  for (let i = 0; i <= 60 * 30; i++) {
    const tt = i / 60;
    const s = tt > delay ? 0.5 * a * (tt - delay) ** 2 : 0;
    if (t.feed(tt, s)) break;
  }
  const at = (x: number) => Math.sqrt((2 * x) / a);
  const r = t.result!;
  expect(r.reactionS).toBeCloseTo(delay + at(ROLLOUT_M), 2);
  // 60 ft from the starting line, timed from the stage beam
  expect(r.sixtyFtS).toBeCloseTo(at(SIXTY_FT_M) - at(ROLLOUT_M), 2);
  expect(r.etS).toBeCloseTo(at(QUARTER_M) - at(ROLLOUT_M), 2);
  expect(r.trapKmh).toBeCloseTo((TRAP_M / (at(QUARTER_M) - at(QUARTER_M - TRAP_M))) * 3.6, 0);
});

test("leaving before green gives a negative reaction time (red light)", () => {
  const t = new DragTimer();
  // rolls from 0,2 s before green at 2 m/s², timed from the tree (negative times before green)
  for (let i = -90; i <= 60 * 40; i++) {
    const tt = i / 60;
    if (t.feed(tt, tt > -0.8 ? 0.5 * 2 * (tt + 0.8) ** 2 : 0)) break;
  }
  expect(t.result!.reactionS).toBeLessThan(0);
});

test("scores and ranking: drag lower wins, Vmax higher wins", () => {
  const r = { reactionS: 0.5, sixtyFtS: 2.5, etS: 18, trapKmh: 120 };
  expect(dragScore(r, 18.2)).toBeCloseTo(0.3, 9);
  expect(vmaxScore(160, 170)).toBeCloseTo(160 / 170, 9);
  const f = [{ name: "a", carName: "", score: 0.5 }, { name: "b", carName: "", score: 0.2 }];
  expect(rank(f, "drag")[0]!.name).toBe("b");
  expect(rank(f, "vmax")[0]!.name).toBe("a");
});

test("opponents are deterministic per seed, 3–5 of the nearest class", () => {
  const a = opponentsFor(BEATER_ID, "drag1");
  expect(opponentsFor(BEATER_ID, "drag1")).toEqual(a);
  expect(a.length).toBe(4);
  expect(opponentsFor(BEATER_ID, "drag1", 9).length).toBe(5);
  expect(opponentsFor(BEATER_ID, "drag1", 1).length).toBe(3);
  // the C1's class: no sports cars
  for (const o of a) expect(["car-vw-golf7-gti", "car-ferrari-458", "car-bmw-m3-e92"]).not.toContain(o.carId);
  const e1 = opponentEntries(BEATER_ID, "drag1", "drag");
  expect(opponentEntries(BEATER_ID, "drag1", "drag")).toEqual(e1);
  for (const e of e1) {
    expect(e.drag!.etS).toBeGreaterThan(10);
    expect(e.drag!.etS).toBeLessThan(25);
  }
});

test("the C1 on the quarter mile and the Vmax straight (same core as the player)", () => {
  const c1 = libraryCar(BEATER_ID);
  const d = botRun(c1.setup, c1.engineId, { distM: QUARTER_M });
  // C1 1.0 (68 PS, 13,7 s 0–100): a quarter mile of ≈ 19 s at ≈ 115–125 km/h is plausible [S]
  expect(d.drag!.etS).toBeGreaterThan(16.5);
  expect(d.drag!.etS).toBeLessThan(20.5);
  expect(d.drag!.trapKmh).toBeGreaterThan(105);
  expect(d.drag!.trapKmh).toBeLessThan(135);
  const v = botRun(c1.setup, c1.engineId, { distM: 3000 });
  expect(v.vmaxKmh).toBeGreaterThan(140);
  expect(v.vmaxKmh).toBeLessThan(185);
});

// #108: an electric career car keeps its state of charge; a broken value rejects the save
test("career car SoC round-trips and is validated", () => {
  const c = newCareer();
  c.cars[0]!.soc = 0.42;
  expect(parseCareer(JSON.parse(JSON.stringify(c)))!.cars[0]!.soc).toBe(0.42);
  (c.cars[0] as { soc: number }).soc = 3;
  expect(parseCareer(JSON.parse(JSON.stringify(c)))).toBeNull();
});

test("career car pack temperature round-trips and starts the charging session (#108, review #197)", () => {
  const c = newCareer();
  expect(packTempOf(c.cars[0]!)).toBe(CAREER_AMBIENT_C);
  c.cars[0]!.batteryC = 41.5;
  const back = parseCareer(JSON.parse(JSON.stringify(c)))!;
  expect(back.cars[0]!.batteryC).toBe(41.5);
  expect(packTempOf(back.cars[0]!)).toBe(41.5);
  (c.cars[0] as { batteryC: number }).batteryC = 500;
  expect(parseCareer(JSON.parse(JSON.stringify(c)))).toBeNull();
});
