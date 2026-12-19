// Karriere part 2 (#42): hill climb and efficiency evaluation, dealer economy, chapters 2–5, v1 save migration and the
// anti-grind checks of v1 extended to the new events.
import { expect, test } from "bun:test";
import {
  CHAPTERS, DEALER_STOCK, EVENTS, JOB1, JOB4, SCENES, activeCar, advanceChapter, applyChoice, buyCar, buyPrice, carValue, chapterGoals, dealerStock,
  eventOpen, jobsOpen, markIntroSeen, newCareer, pendingIntro, objectiveMet, openObjectives, parseCareer, prizeFor, purseOf, recordWin, repairCost, repairDiscount, sceneFor,
  sellCar, sellPrice, stockAsCar, type CareerState,
} from "../../src/data/career.ts";
import {
  CORNER_PENALTY_S, ECO, HILL_CORNERS, botRun, cornerLimitKmh, cornerPenalty, courseOf, ecoScore, hillScore, indexOf, opponentEntries, per100km, rank,
} from "../../src/data/career-race.ts";
import { libraryCar } from "../../src/data/vehicle-library.ts";

const C1 = "car-citroen-c1-10";
const finishChapter = (c: CareerState) => {
  for (const o of CHAPTERS[c.chapter - 1]!.objectives) if (!c.done.includes(o.id)) c.done.push(o.id);
};

test("corners: v = √(μ·g·r), a corner more than 10 % too fast costs 5 s", () => {
  expect(cornerLimitKmh(15, 1)).toBeCloseTo(Math.sqrt(9.81 * 15) * 3.6, 9);
  expect(cornerLimitKmh(15, 0.5)).toBeLessThan(cornerLimitKmh(15, 1));
  const lim = cornerLimitKmh(12, 1);
  expect(cornerPenalty(lim * 1.09, 12, 1)).toBe(0);
  expect(cornerPenalty(lim * 1.11, 12, 1)).toBe(CORNER_PENALTY_S);
  expect(hillScore(200, 5, 198)).toBeCloseTo(7, 9);
});

test("efficiency: consumption per 100 km, 0,3 per started 10 s over the limit, lower wins", () => {
  expect(per100km(0.3, 6)).toBeCloseTo(5, 9);
  expect(per100km(0.3, 0.05)).toBe(99);
  expect(ecoScore(4, ECO.limitS, ECO.limitS)).toBe(4);
  expect(ecoScore(4, ECO.limitS + 1, ECO.limitS)).toBeCloseTo(4.3, 9);
  expect(ecoScore(4, ECO.limitS + 10, ECO.limitS)).toBeCloseTo(4.3, 9);
  expect(ecoScore(4, ECO.limitS + 25, ECO.limitS)).toBeCloseTo(4.9, 9);
  const f = [{ name: "a", carName: "", score: 4.2 }, { name: "b", carName: "", score: 3.9 }];
  expect(rank(f, "efficiency")[0]!.name).toBe("b");
  expect(rank(f, "hill")[0]!.name).toBe("b");
});

test("the C1 on the Alpenpass: plausible time, brakes for the hairpins, slower in the wet and worn", () => {
  const c1 = libraryCar(C1);
  const dry = botRun(c1.setup, c1.engineId, courseOf("hill"));
  // 6 km, ≈ 260 m of height, six corners: ≈ 3–5 min for 68 PS
  expect(dry.timeS).toBeGreaterThan(170);
  expect(dry.timeS).toBeLessThan(300);
  expect(dry.penaltyS).toBe(0);
  const wet = botRun(c1.setup, c1.engineId, courseOf("hill", undefined, "wet"));
  expect(wet.timeS).toBeGreaterThan(dry.timeS);
  const worn = botRun(c1.setup, c1.engineId, { ...courseOf("hill"), cond: { engine: 0.58, clutch: 0.35, tyres: 0.25, brakes: 0.45 } });
  expect(worn.timeS).toBeGreaterThan(dry.timeS);
  expect(HILL_CORNERS.every((k, i) => i === 0 || k.atM > HILL_CORNERS[i - 1]!.atM)).toBe(true);
});

test("the C1 on the efficiency route: a light foot gives a few litres, the field is deterministic", () => {
  const c1 = libraryCar(C1);
  const r = botRun(c1.setup, c1.engineId, { ...courseOf("efficiency"), ecoKmh: 60 });
  const l = per100km(r.fuelL, ECO.distM / 1000);
  expect(l).toBeGreaterThan(2);
  expect(l).toBeLessThan(6.5);
  expect(r.timeS).toBeLessThan(ECO.limitS + 60);
  const a = opponentEntries(C1, "eco3", "efficiency");
  expect(opponentEntries(C1, "eco3", "efficiency")).toEqual(a);
  for (const e of a) {
    expect(e.per100!).toBeGreaterThan(2);
    expect(e.per100!).toBeLessThan(12);
  }
  // v1 fields unchanged: the eco speeds come from their own seed stream
  expect(opponentEntries(C1, "drag1", "drag").map((e) => e.name)).toEqual(opponentEntries(C1, "drag1", "drag").map((e) => e.name));
});

test("hill index: the opponents are scored against their own model's best", () => {
  const field = opponentEntries(C1, "hill2", "hill");
  expect(field.length).toBe(4);
  for (const f of field) {
    expect(f.timeS!).toBeGreaterThan(100);
    // a driver of the field is at most a few seconds off his index (reaction, shift point)
    expect(f.score).toBeGreaterThan(-0.01);
    expect(f.score).toBeLessThan(15);
  }
  expect(indexOf(C1, "efficiency")).toBe(0);
});

test("dealer: stock by chapter, each car once, buy and sell at once loses money, never the last car", () => {
  const c = newCareer();
  expect(dealerStock(c).every((s) => s.chapter === 1)).toBe(true);
  c.chapter = 3;
  expect(dealerStock(c).length).toBeGreaterThan(dealerStock({ ...c, chapter: 1 }).length);
  const s = dealerStock(c)[0]!;
  const price = buyPrice(s);
  expect(price).toBeGreaterThan(carValue(stockAsCar(s)));
  c.money = price - 1;
  expect(buyCar(c, s)).toBe(false);
  c.money = price + 100;
  expect(buyCar(c, s)).toBe(true);
  expect(c.money).toBe(100);
  expect(c.active).toBe(s.id);
  expect(dealerStock(c)).not.toContain(s);
  expect(buyCar(c, s)).toBe(false);
  // no loop: selling straight back gets less than it cost
  const got = sellCar(c, s.id);
  expect(got).toBeLessThan(price);
  expect(got).toBe(sellPrice(stockAsCar(s)));
  expect(c.active).toBe("c1");
  expect(sellCar(c, "c1")).toBe(0);
  expect(c.cars.length).toBe(1);
  // every stock car exists in the library and gets a sane price
  for (const x of DEALER_STOCK) {
    expect(libraryCar(x.carId).id).toBe(x.carId);
    expect(buyPrice(x)).toBeGreaterThan(500);
    expect(buyPrice(x)).toBeLessThan(40000);
  }
});

test("restoring a stock car pays a little at most, never a loop (each car once)", () => {
  for (const s of DEALER_STOCK) {
    const car = stockAsCar(s);
    const lib = libraryCar(s.carId);
    const repairs = (["engine", "clutch", "tyres", "brakes"] as const).reduce((sum, p) => sum + repairCost(p, car.cond[p], lib), 0);
    const restored = { ...car, cond: { engine: 100, clutch: 100, tyres: 100, brakes: 100 } };
    const profit = sellPrice(restored) - buyPrice(s) - repairs;
    expect(profit).toBeLessThan(buyPrice(s) * 0.1);
  }
});

test("chapters: 1 → 5 in order, the rival race ends each, chapter 5 is the last", () => {
  const c = newCareer();
  expect(advanceChapter(c)).toBe(false);
  for (let n = 1; n <= 5; n++) {
    expect(c.chapter).toBe(n);
    expect(openObjectives(c).length).toBeGreaterThan(0);
    const ch = CHAPTERS[n - 1]!;
    const last = ch.objectives.at(-1)!;
    // the last objective is a rival race of this chapter
    const ev = EVENTS.find((e) => e.objective === last.id)!;
    expect(ev.rival).toBeDefined();
    expect(ev.chapter ?? 1).toBe(n);
    // 2–3 light goals per chapter
    expect(chapterGoals(c).length).toBeGreaterThanOrEqual(2);
    expect(chapterGoals(c).length).toBeLessThanOrEqual(3);
    finishChapter(c);
    expect(advanceChapter(c)).toBe(n < 5);
  }
  expect(c.chapter).toBe(5);
  expect(c.done).toContain("rival5");
});

test("events and jobs open by chapter, the rival needs the win, qualifying the podium", () => {
  const c = newCareer();
  const hill = EVENTS.find((e) => e.id === "hill2")!;
  expect(eventOpen(c, hill)).toBe(false);
  expect(jobsOpen(c)).toEqual([JOB1]);
  finishChapter(c);
  advanceChapter(c);
  expect(eventOpen(c, hill)).toBe(false);
  c.done.push("test2");
  expect(eventOpen(c, hill)).toBe(true);
  c.chapter = 4;
  expect(jobsOpen(c)).toContain(JOB4);
  const q = EVENTS.find((e) => e.id === "quali5")!;
  expect(objectiveMet(q, true, 3)).toBe(true);
  expect(objectiveMet(q, true, 4)).toBe(false);
  expect(objectiveMet(EVENTS.find((e) => e.id === "rival5")!, true, 2)).toBe(false);
  expect(objectiveMet(hill, false, 1)).toBe(false);
});

test("fun check: every chapter brings a new driving activity, every scene exists, choices have consequences", () => {
  const kinds = (n: number) => new Set([...EVENTS.filter((e) => (e.chapter ?? 1) === n).map((e) => `${e.type}${e.surface ?? ""}${e.distM ?? ""}`), ...(n === 4 ? [JOB4.route] : []), ...(n === 2 ? ["test drive"] : [])]);
  const seen = new Set<string>();
  for (let n = 1; n <= 5; n++) {
    const fresh = [...kinds(n)].filter((k) => !seen.has(k));
    expect(fresh.length).toBeGreaterThan(0);
    for (const k of kinds(n)) seen.add(k);
  }
  for (const ch of CHAPTERS) {
    for (const id of [ch.intro!, ch.won, ch.lost, ...ch.objectives.map((o) => o.scene).filter((x): x is string => !!x)]) expect(SCENES[id]).toBeDefined();
    for (const o of ch.objectives) if (o.after) expect(ch.objectives.some((x) => x.id === o.after)).toBe(true);
  }
  // snappy: no line longer than two short sentences on a phone
  for (const s of Object.values(SCENES)) for (const [, line] of s.lines) expect(line.length).toBeLessThan(140);
});

test("choices: a bet never exceeds the cash, money and flags are kept, flags change later scenes and effects", () => {
  const c = newCareer();
  c.money = 300;
  applyChoice(c, SCENES.qualied5!.choices![2]!);
  expect(c.bet).toBe(300);
  applyChoice(c, SCENES.ecoed3!.choices![0]!);
  expect(c.money).toBe(550);
  expect(c.done).toContain("sponsor");
  expect(sceneFor(c, SCENES.intro5!).lines.length).toBe(SCENES.intro5!.lines.length + 1);
  // declined sponsor: Heinz' last tyres at the start of chapter 5
  const d = newCareer();
  applyChoice(d, SCENES.ecoed3!.choices![1]!);
  d.chapter = 4;
  finishChapter(d);
  expect(activeCar(d).cond.tyres).toBeLessThan(100);
  advanceChapter(d);
  expect(activeCar(d).cond.tyres).toBe(100);
  // the kept dyno makes repairs cheaper, the sold one pays the bank
  const k = newCareer();
  applyChoice(k, SCENES.intro4!.choices![1]!);
  expect(repairDiscount(k)).toBeCloseTo(0.15, 9);
  const lib = libraryCar(C1);
  expect(repairCost("engine", 50, lib, repairDiscount(k))).toBeLessThan(repairCost("engine", 50, lib));
  const sold = newCareer();
  applyChoice(sold, SCENES.intro4!.choices![0]!);
  expect(sold.money).toBe(3000 + 1500);
});

test("v1 save migrates: bests added, who beat Dennis goes on in chapter 2", () => {
  // a v1 save as v1 wrote it (PR #192)
  const v1 = {
    v: 1, money: 2140.5, chapter: 1, done: ["tank1", "job1", "drag1", "rival1"], bet: 0, sideJobs: 0, active: "c1",
    best: { etS: 19.1, vmaxKmh: null },
    cars: [{ uid: "c1", carId: C1, km: 214_030.2, fuelL: 21.3, stage: 1, cond: { engine: 57.9, clutch: 34, tyres: 24.5, brakes: 44 } }],
  };
  const c = parseCareer(structuredClone(v1))!;
  expect(c.v).toBe(2);
  expect(c.chapter).toBe(2);
  expect(c.best).toEqual({ etS: 19.1, vmaxKmh: null, hillS: null, ecoPer100: null });
  expect(c.money).toBe(2140.5);
  expect(activeCar(c).stage).toBe(1);
  expect(openObjectives(c).map((o) => o.id)).toEqual(["test2"]);
  // the chapter 2 intro shows once on the first visit
  expect(pendingIntro(c)).toBe("intro2");
  markIntroSeen(c);
  expect(pendingIntro(c)).toBeNull();
  const mid = parseCareer({ ...structuredClone(v1), done: ["tank1"] })!;
  expect(mid.chapter).toBe(1);
  expect(parseCareer({ ...structuredClone(v1), v: 3 })).toBeNull();
  // v2 round trip, an electric car keeps its charge and pack temperature (#108)
  expect(parseCareer(JSON.parse(JSON.stringify(c)))).toEqual(c);
  const ev = parseCareer({ ...structuredClone(v1), cars: [{ ...v1.cars[0]!, soc: 0.35, batteryC: 31 }] })!;
  expect(ev.cars[0]!.soc).toBe(0.35);
  expect(ev.cars[0]!.batteryC).toBe(31);
  expect(parseCareer(JSON.parse(JSON.stringify(ev)))).toEqual(ev);
});

test("anti-grind: every rival pays once, the bank bill is no loop, a mediocre hill run earns at most the entry back", () => {
  const c = newCareer();
  for (const e of EVENTS.filter((x) => x.rival)) {
    expect(purseOf(c, e)).toBe(e.purse);
    c.done.push(e.objective!);
    expect(purseOf(c, e)).toBe(0);
  }
  const e = EVENTS.find((x) => x.id === "hill2")!;
  const field = opponentEntries(C1, e.id, "hill");
  // a human run 6 s over the index (late braking once, shifting by ear)
  const me = { name: "Du", carName: "", score: 6, player: true };
  const all = rank([me, ...field], "hill");
  const net = prizeFor(e.purse, all.indexOf(me) + 1, all.length, e.entry) - e.entry;
  expect(net).toBeLessThanOrEqual(0);
  // purses stay below a cheap used car: the chapter's money is earned in a handful of drives, not hundreds
  for (const x of EVENTS) expect(x.purse).toBeLessThanOrEqual(2000);
});

test("anti-grind: hill and efficiency purses halve with every win against the same field", () => {
  const c = newCareer();
  for (const id of ["hill2", "eco3", "quali5"]) {
    const e = EVENTS.find((x) => x.id === id)!;
    expect(purseOf(c, e)).toBe(e.purse);
    recordWin(c, e);
    expect(purseOf(c, e)).toBe(Math.round(e.purse / 2 / 5) * 5);
    recordWin(c, e);
    expect(purseOf(c, e)).toBeLessThanOrEqual(e.purse / 4 + 5);
  }
  // ten farmed wins of the training earn less than two first wins would
  const hill = EVENTS.find((x) => x.id === "hill2")!;
  const d = newCareer();
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += prizeFor(purseOf(d, hill), 1, 5, hill.entry) - hill.entry;
    recordWin(d, hill);
  }
  expect(sum).toBeLessThan(2 * hill.purse);
  // drag and Vmax keep their purse (v1), rivals pay once
  const drag = EVENTS.find((x) => x.id === "drag1")!;
  recordWin(d, drag);
  expect(purseOf(d, drag)).toBe(drag.purse);
});

test("a choice taken twice (double click) pays once", () => {
  const c = newCareer();
  const sold = SCENES.intro4!.choices![0]!;
  applyChoice(c, sold);
  applyChoice(c, sold);
  expect(c.money).toBe(3000 + 1500);
  expect(c.done.filter((d) => d === "soldDyno").length).toBe(1);
});
