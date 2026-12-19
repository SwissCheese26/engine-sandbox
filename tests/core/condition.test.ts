// Issue #191: part condition acts on the physics (condition.ts, vehicle.md §14). New parts change nothing, the
// realism level "off" ignores the condition, repairs (condition back to 1) restore the new car exactly.
import { expect, test } from "bun:test";
import { Drivetrain, EngineSimulator, brakeShare, clutchCapacityNm, compressionLoss, defaultInputs, summarize, tyreDamageScale, tyreGripShare } from "../../src/core/index.ts";
import { QUARTER_M, botRun } from "../../src/data/career-race.ts";
import { libraryConfig } from "../../src/data/engine-library.ts";
import { libraryCar } from "../../src/data/vehicle-library.ts";

const NEW = { engine: 1, clutch: 1, tyres: 1, brakes: 1 };
const c1 = libraryCar("car-citroen-c1-10");
const golf = libraryCar("car-vw-golf6-tdi");

test("every factor is exactly neutral at 100 % and stays in range", () => {
  expect(compressionLoss(1)).toBe(0);
  expect(clutchCapacityNm(400, 250, 1)).toBe(400);
  expect(tyreGripShare(1)).toBe(1);
  expect(tyreDamageScale(1)).toBe(1);
  for (const T of [20, 300, 900]) expect(brakeShare(1, T)).toBe(1);
  expect(compressionLoss(0)).toBeCloseTo(0.2, 9);
  expect(clutchCapacityNm(400, 250, 0)).toBeCloseTo(150, 9);
  expect(tyreGripShare(0)).toBeCloseTo(0.88, 9);
  // worn brakes fade when hot
  expect(brakeShare(0.4, 600)).toBeLessThan(brakeShare(0.4, 100));
  expect(brakeShare(0.4, 100)).toBeCloseTo(1 - 0.6 * 0.2, 9);
  // garbage in: treated as new
  expect(compressionLoss(Number.NaN)).toBe(0);
});

test("library cars at 100 % drive exactly as without a condition (sandbox unchanged)", () => {
  const a = botRun(c1.setup, c1.engineId, { distM: QUARTER_M });
  const b = botRun(c1.setup, c1.engineId, { distM: QUARTER_M, cond: NEW });
  expect(b.drag).toEqual(a.drag!);
  expect(b.fuelL).toBe(a.fuelL);
});

test("a worn engine and clutch are slower, the realism level off ignores them, repair restores", () => {
  const nw = botRun(c1.setup, c1.engineId, { distM: QUARTER_M }).drag!.etS;
  const eng = botRun(c1.setup, c1.engineId, { distM: QUARTER_M, cond: { ...NEW, engine: 0.5 } }).drag!.etS;
  const clu = botRun(golf.setup, golf.engineId, { distM: QUARTER_M, cond: { ...NEW, clutch: 0.2 } }).drag!.etS;
  const golfNew = botRun(golf.setup, golf.engineId, { distM: QUARTER_M }).drag!.etS;
  expect(eng).toBeGreaterThan(nw + 0.3);
  // still a car: a tired engine is not a dead one
  expect(eng).toBeLessThan(nw * 1.15);
  // the Golf TDI's 320 Nm through a worn-out clutch: it slips under full load
  expect(clu).toBeGreaterThan(golfNew + 0.3);
  const off = botRun(c1.setup, c1.engineId, { distM: QUARTER_M, cond: { engine: 0.3, clutch: 0.2, tyres: 0.1, brakes: 0.1 }, damage: "off" }).drag!.etS;
  expect(off).toBeCloseTo(botRun(c1.setup, c1.engineId, { distM: QUARTER_M, damage: "off" }).drag!.etS, 6);
});

/**
 * Accelerates to 100 km/h, drags the brakes for `dragS` at full throttle (a pass descent's heat), then brakes with
 * half the pedal: stopping distance m, disc °C at the start of the stop and the largest brake loss.
 */
function stop(cond: typeof NEW, dragS = 0) {
  const cfg = libraryConfig(c1.engineId);
  const sim = new EngineSimulator(cfg);
  const dt = new Drivetrain(cfg, summarize(cfg));
  dt.applyCar(c1.setup);
  sim.setCondition(cond.engine);
  dt.setCondition(cond);
  const inp = { ...defaultInputs(), ignition: true, starter: true, startWarm: true, dynoMode: "vehicle" as const };
  const h = 1 / 60;
  const step = (pedal: number, brake: number) => {
    if (sim.state.rpm > 5800 && dt.state.gear < dt.state.gearCount && !dt.state.shifting) dt.shift(1);
    sim.step(h, { ...inp, vehicle: dt.inputs(h, sim.state, pedal, brake), pedal: dt.effectivePedal(pedal) });
  };
  for (let i = 0; i < 120; i++) step(0, 1);
  inp.starter = false;
  for (let i = 0; i < 60 * 60 && dt.state.speedKmh < 100; i++) step(1, 0);
  for (let i = 0; i < dragS * 60; i++) step(1, dt.state.speedKmh > 60 ? 0.1 : 0);
  for (let i = 0; i < 60 * 60 && dt.state.speedKmh < 100; i++) step(1, 0);
  const disc = dt.state.brakeDiscC ?? 0;
  const p0 = dt.state.positionM ?? 0;
  let loss = 0;
  for (let i = 0; i < 60 * 30 && dt.state.speedKmh > 0.5; i++) {
    step(0, 0.5);
    loss = Math.max(loss, dt.state.brakeLoss ?? 0);
  }
  return { dist: (dt.state.positionM ?? 0) - p0, disc, loss };
}

test("worn brakes stop longer and fade when hot; new brakes keep their distance", () => {
  const n = stop(NEW);
  const w = stop({ ...NEW, brakes: 0.3 });
  expect(w.dist).toBeGreaterThan(n.dist * 1.08);
  const wHot = stop({ ...NEW, brakes: 0.3 }, 60);
  expect(wHot.disc).toBeGreaterThan(w.disc + 100);
  expect(wHot.loss).toBeGreaterThan(w.loss);
  expect(wHot.dist).toBeGreaterThan(w.dist);
  const nHot = stop(NEW, 60);
  expect(nHot.dist).toBeCloseTo(n.dist, 0);
});

test("worn tyres grip less and take carcass damage faster", () => {
  const cfg = libraryConfig(c1.engineId);
  const mk = (tyres: number) => {
    const dt = new Drivetrain(cfg, summarize(cfg));
    dt.applyCar(c1.setup);
    dt.setCondition({ tyres });
    return dt.state.grip;
  };
  expect(mk(0.25)).toBeCloseTo(mk(1) * tyreGripShare(0.25), 6);
  expect(mk(0.25)).toBeLessThan(mk(1));
  expect(tyreDamageScale(0.25)).toBeGreaterThan(3);
});

test("a worn engine still starts cold and idles (the idle control makes up the leak)", () => {
  const sim = new EngineSimulator(libraryConfig(c1.engineId));
  sim.setCondition(0.3);
  const inp = { ...defaultInputs(), ignition: true, starter: true, startWarm: false };
  for (let i = 0; i < 60; i++) sim.step(1 / 60, inp);
  inp.starter = false;
  for (let i = 0; i < 600; i++) sim.step(1 / 60, inp);
  expect(sim.state.running).toBe(true);
  expect(sim.state.rpm).toBeGreaterThan(600);
});
