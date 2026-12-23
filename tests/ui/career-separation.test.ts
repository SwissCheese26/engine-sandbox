// Karriere (#199): Sandbox and career never share per-vehicle state; starting cars; v2 saves migrate; a refuel or a
// delivery left half-way keeps its progress; the stop hint always says how far the door is.
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Drivetrain, summarize } from "../../src/core/index.ts";
import { libraryConfig } from "../../src/data/engine-library.ts";
import { libraryCar } from "../../src/data/vehicle-library.ts";
import {
  BEATER_ID, CAREER_BACKUP_KEY, CAREER_FUEL_PRICE, CAREER_KEY, RESUME_BEFORE_M, START_CARS, START_MONEY, STOP_WINDOW, activeCar, clearTrip,
  findTrip, introScene, keepTrip, loadCareer, newCareer, parseCareer, resumePos, stopHint,
} from "../../src/data/career.ts";
import { MemoryStorage, enterCareerScope, gameStorage, inCareerScope } from "../../src/ui/game-storage.ts";
import { CUSTOM_KEY, loadCustom, loadVehicle, saveCustom, vehicleKey } from "../../src/ui/vehicle-custom.ts";

const real = new MemoryStorage();
beforeAll(() => {
  (globalThis as { localStorage?: Storage }).localStorage = real;
});
let leave: (() => void) | null = null;
afterEach(() => {
  leave?.();
  leave = null;
  real.clear();
});

const c1 = libraryCar(BEATER_ID);
const key = vehicleKey(c1.id, "car");
function c1Drivetrain() {
  const cfg = libraryConfig(c1.engineId);
  return new Drivetrain(cfg, summarize(cfg), "manual");
}
const loadC1 = (d: Drivetrain) => loadVehicle(d, () => d.applyCar(structuredClone(c1.setup)), key);

describe("Sandbox and career storage (#199)", () => {
  test("a Sandbox final drive does not reach the career's C1, and comes back after the drive", () => {
    saveCustom(key, { kind: "car", finalDrive: 2.0 });
    const sandbox = c1Drivetrain();
    loadC1(sandbox);
    expect(sandbox.state.finalDrive).toBe(2.0);
    leave = enterCareerScope();
    expect(inCareerScope()).toBe(true);
    const career = c1Drivetrain();
    expect(loadC1(career).custom).toBe(false);
    const factory = c1Drivetrain();
    factory.applyCar(structuredClone(c1.setup));
    expect(career.state.finalDrive).toBe(factory.state.finalDrive);
    expect(career.state.finalDrive).not.toBe(2.0);
    leave();
    leave = null;
    expect(loadCustom(key)?.finalDrive).toBe(2.0);
  });

  test("what a career drive stores never reaches the Sandbox, and the next drive starts from factory again", () => {
    saveCustom(key, { kind: "car", finalDrive: 4.6 });
    leave = enterCareerScope();
    saveCustom(key, { kind: "car", finalDrive: 2.5 });
    gameStorage()!.setItem("pruefzelle.tank", '{"levelL":1}');
    leave();
    expect(loadCustom(key)?.finalDrive).toBe(4.6);
    expect(real.getItem("pruefzelle.tank")).toBeNull();
    leave = enterCareerScope();
    expect(gameStorage()!.getItem(CUSTOM_KEY)).toBeNull();
  });

  test("outside a career drive the Sandbox uses localStorage", () => {
    expect(inCareerScope()).toBe(false);
    expect(gameStorage()).toBe(real);
  });
});

describe("starting cars (#199)", () => {
  test("three worn beaters with own strengths, wear and Gerd's line", () => {
    expect(START_CARS.map((s) => s.carId)).toEqual([BEATER_ID, "car-vw-golf6-tdi", "car-bmw-116i-f20"]);
    expect(libraryCar("car-bmw-116i-f20").setup.vehicle.driveLayout).toBe("rwd");
    for (const s of START_CARS) {
      const c = newCareer(s.id);
      const car = activeCar(c);
      expect(car.carId).toBe(s.carId);
      expect(c.money).toBe(START_MONEY);
      expect(car.km).toBeGreaterThan(150_000);
      expect(Math.min(...Object.values(car.cond))).toBeLessThan(50);
      expect(introScene(c).lines.some(([w, t]) => w === "gerd" && t === s.gerd)).toBe(true);
      expect(parseCareer(JSON.parse(JSON.stringify(c)))).toEqual(c);
    }
    // each starts with other faults ahead
    expect(new Set(START_CARS.map((s) => JSON.stringify(s.cond))).size).toBe(3);
  });

  test("unknown id: the C1", () => {
    expect(activeCar(newCareer("x")).carId).toBe(BEATER_ID);
  });
});

describe("save migration and progress (#199)", () => {
  test("a v2 save keeps money, progress and cars and becomes v3 at the workshop", () => {
    const v2 = { v: 2, money: 812.5, chapter: 3, done: ["tank1", "job1", "rival1", "rival2"], bet: 0, sideJobs: 1, best: { etS: 19.2 }, active: "c1",
      cars: [{ uid: "c1", carId: BEATER_ID, km: 215_300, fuelL: 12, stage: 1, cond: { engine: 55, clutch: 30, tyres: 20, brakes: 40 } }] };
    const c = parseCareer(v2)!;
    expect(c.v).toBe(3);
    expect(c.at).toBe("werkstatt");
    expect(c.money).toBe(812.5);
    expect(c.chapter).toBe(3);
    expect(c.done).toEqual(v2.done);
    expect(activeCar(c).stage).toBe(1);
    expect(c.trips).toEqual([]);
  });

  test("a station stop and jobs left half-way survive a reload; broken trips are dropped", () => {
    const c = newCareer();
    c.at = "tanke";
    keepTrip(c, { kind: "job", jobId: "job1", posM: 1800, timeS: 95, fuelUsedL: 0.2 });
    keepTrip(c, { kind: "travel", to: "tanke", from: "werkstatt", posM: 600, timeS: 40, fuelUsedL: 0.05 });
    const back = parseCareer(JSON.parse(JSON.stringify(c)))!;
    expect(back.at).toBe("tanke");
    expect(back.trips).toEqual(c.trips);
    expect(parseCareer({ ...c, trips: [{ kind: "job", jobId: "nope", posM: 1, timeS: 1, fuelUsedL: 0 }] })!.trips).toEqual([]);
    expect(parseCareer({ ...c, trips: [{ kind: "travel", to: "nirgends", posM: 5, timeS: 1, fuelUsedL: 0 }] })!.trips).toEqual([]);
    // an early v3 save with one trip
    const { trips: _t, ...early } = c;
    expect(parseCareer({ ...early, trip: { kind: "job", jobId: "job1", posM: 10, timeS: 1, fuelUsedL: 0 } })!.trips.length).toBe(1);
  });

  test("arriving at the station keeps a job left half-way (review #200)", () => {
    const c = newCareer();
    keepTrip(c, { kind: "job", jobId: "job1", posM: 1800, timeS: 95, fuelUsedL: 0.2 });
    keepTrip(c, { kind: "travel", to: "tanke", from: "werkstatt", posM: 600, timeS: 40, fuelUsedL: 0.05 });
    clearTrip(c, "travel", "tanke");
    expect(findTrip(c, "travel", "tanke")).toBeUndefined();
    expect(findTrip(c, "job", "job1")?.posM).toBe(1800);
  });

  test("a resumed drive starts before its stop, so it is driven and braked again", () => {
    expect(resumePos(1500, 4000)).toBe(1500);
    expect(resumePos(3990, 4000)).toBe(4000 - RESUME_BEFORE_M);
    expect(resumePos(100, 150)).toBe(0);
  });

  test("an unreadable save is kept aside before a new career overwrites it", () => {
    const st = new MemoryStorage();
    st.setItem(CAREER_KEY, "{kaputt");
    expect(loadCareer(st)).toBeNull();
    expect(st.getItem(CAREER_BACKUP_KEY)).toBe("{kaputt");
    st.setItem(CAREER_KEY, '{"v":9}');
    loadCareer(st);
    expect(st.getItem(CAREER_BACKUP_KEY)).toBe("{kaputt");
  });

  test("the career has its own fuel prices", () => {
    expect(CAREER_FUEL_PRICE.diesel).toBeGreaterThan(1);
    expect(CAREER_FUEL_PRICE.petrol).toBeGreaterThan(1);
  });
});

describe("stop hint (#199: 'wenn ich liefere, passiert nichts')", () => {
  test("short of the door, at it and past it: always the metres", () => {
    expect(stopHint(3900, 4000, "Kunde")).toBe("Kunde in 100 m: anhalten, wenn du da bist");
    expect(stopHint(4000 - STOP_WINDOW.m, 4000, "Kunde")).toBe("Kunde: hier anhalten!");
    expect(stopHint(4120, 4000, "Kunde")).toBe("120 m zu weit: Rückwärtsgang und zurück, oder einmal um den Block");
  });
});
