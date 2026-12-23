// Karriere (#199): the world (weather from seed and day, time of day), symptoms from wear, the diagnosis and its
// prices, the town map's travel cost; all of src/data/career-world.ts.
import { describe, expect, test } from "bun:test";
import { BEATER_ID, EVENTS, activeCar, libOf, newCareer, parseCareer, raceToday, repairCost, type Part } from "../../src/data/career.ts";
import {
  CAN_L, TOW_EUR, VENUE, WARM_MIN, absMinute, DAY_END_MIN, DAY_START_MIN, DIAG_VALID_KM, LABOUR_SHARE, PLACES, SYMPTOMS, advanceClock, ambientAt, coupledRpm, diagnose, diagnosisValid,
  routeBetween, symptomsOf, travelCost, vagueHint, weatherOf, worldEnvironment,
} from "../../src/data/career-world.ts";

describe("weather from seed and day", () => {
  test("deterministic: same seed and day, same weather; another day or seed differs somewhere", () => {
    expect(weatherOf(42, 7)).toEqual(weatherOf(42, 7));
    const a = Array.from({ length: 30 }, (_, d) => JSON.stringify(weatherOf(42, d)));
    const b = Array.from({ length: 30 }, (_, d) => JSON.stringify(weatherOf(43, d)));
    expect(a).not.toEqual(b);
    expect(new Set(a).size).toBeGreaterThan(5);
  });

  test("all four kinds appear in roughly their shares over a season", () => {
    const n = { dry: 0, wet: 0, cold: 0, warm: 0 };
    for (let d = 1; d <= 2000; d++) n[weatherOf(7, d).kind]++;
    expect(n.dry / 2000).toBeGreaterThan(0.33);
    expect(n.wet / 2000).toBeGreaterThan(0.24);
    expect(n.cold / 2000).toBeGreaterThan(0.1);
    expect(n.warm / 2000).toBeGreaterThan(0.1);
  });

  test("the physics gets the day's road and the hour's air temperature", () => {
    let wet = 0;
    for (let d = 1; d < 50 && !wet; d++) if (weatherOf(1, d).kind === "wet") wet = d;
    expect(worldEnvironment(1, wet, 12 * 60).weather).toBe("wet");
    const w = weatherOf(1, wet);
    expect(ambientAt(w, 15 * 60)).toBe(w.highC);
    expect(ambientAt(w, 5 * 60)).toBeLessThan(w.highC);
    const cold = { kind: "cold" as const, label: "", highC: 1 };
    expect(ambientAt(cold, 6 * 60)).toBeLessThan(-2);
  });

  test("the clock runs into the next day in the evening", () => {
    const w = { day: 1, minute: DAY_START_MIN };
    expect(advanceClock(w, 30)).toBe(false);
    expect(w.minute).toBe(DAY_START_MIN + 30);
    expect(advanceClock(w, DAY_END_MIN)).toBe(true);
    expect(w).toEqual({ day: 2, minute: DAY_START_MIN });
  });

  test("a new career has its world; a save without one gets one", () => {
    const c = newCareer("c1", 99);
    expect(c.world).toEqual({ seed: 99, day: 1, minute: DAY_START_MIN });
    expect(c.at).toBe("werkstatt");
    const { world: _w, ...old } = c;
    const back = parseCareer({ ...old, v: 2, at: "station" })!;
    expect(back.world.day).toBe(1);
    expect(back.at).toBe("tanke");
  });
});

describe("symptoms from wear", () => {
  const healthy = { engine: 1, clutch: 1, tyres: 1, brakes: 1 };
  const base = { pedal: 1, gear: 2, kmh: 50, slipRpm: 0, brakeLoss: 0 };
  test("a healthy car never shows one", () => {
    expect(symptomsOf({ cond: healthy, ...base, slipRpm: 900, brakeLoss: 0.05, kmh: 120 })).toEqual([]);
  });
  test("a worn clutch flares on full load, a tired engine lacks power, worn brakes fade, old tyres hum", () => {
    expect(symptomsOf({ cond: { ...healthy, clutch: 0.35 }, ...base, slipRpm: 800 })).toEqual(["clutchSlip"]);
    expect(symptomsOf({ cond: { ...healthy, clutch: 0.35 }, ...base, slipRpm: 50 })).toEqual([]);
    expect(symptomsOf({ cond: { ...healthy, engine: 0.5 }, ...base })).toEqual(["noPower"]);
    expect(symptomsOf({ cond: healthy, ...base, pedal: 0, brakeLoss: 0.3 })).toEqual(["brakeFade"]);
    expect(symptomsOf({ cond: { ...healthy, tyres: 0.2 }, ...base, pedal: 0.3, kmh: 90 })).toEqual(["tyreHum"]);
  });
  test("coupled rpm: 100 km/h, r 0,3 m, 1:1 → 884 1/min", () => {
    expect(coupledRpm(100, 0.3, 1, 1)).toBeCloseTo(884.2, 0);
  });
});

describe("diagnosis", () => {
  const car = activeCar(newCareer());
  const lib = libOf(car);
  const cost = (p: Part) => repairCost(p, car.cond[p], lib);
  test("reveals each worn part with parts and labour that add up to the repair price", () => {
    const f = diagnose(car.cond, cost);
    expect(f.map((x) => x.part).sort()).toEqual(["brakes", "clutch", "engine", "tyres"]);
    for (const x of f) {
      expect(x.partsEur + x.labourEur).toBe(cost(x.part));
      expect(x.labourEur / cost(x.part)).toBeCloseTo(LABOUR_SHARE[x.part], 1);
    }
    expect(f.find((x) => x.part === "tyres")!.severity).toBe("schwer");
  });
  test("a new part has no fault", () => {
    expect(diagnose({ engine: 100, clutch: 100, tyres: 100, brakes: 100 }, () => 0)).toEqual([]);
  });
  test("without it only vague hints: what was felt, or how it looks", () => {
    expect(vagueHint("clutch", 35, ["clutchSlip"])).toBe(SYMPTOMS.clutchSlip.hint);
    expect(vagueHint("clutch", 35, [])).toMatch(/nicht sicher/);
    expect(vagueHint("engine", 90, [])).toBeNull();
  });
  test("holds for a while, then it is due again", () => {
    expect(diagnosisValid({ km: 1000 })).toBe(false);
    expect(diagnosisValid({ km: 1010, diagKm: 1000 })).toBe(true);
    expect(diagnosisValid({ km: 1000 + DIAG_VALID_KM, diagKm: 1000 })).toBe(false);
  });
});

describe("town map", () => {
  test("every place is reachable; workshop to station is the old 1,2 km run", () => {
    for (const p of PLACES) expect(routeBetween("werkstatt", p.id)).not.toBeNull();
    expect(travelCost("werkstatt", "tanke", 6)).toEqual({ distM: 1200, route: "flat", minutes: 2, fuelL: 0.07 });
  });
  test("the shortest way over the roads, its time and fuel grow with the distance", () => {
    const r = routeBetween("kemper", "flugplatz")!;
    expect(r.legs.length).toBe(3);
    expect(r.distM).toBe(900 + 1200 + 1400);
    const t = travelCost("kemper", "flugplatz", 8)!;
    expect(t.minutes).toBe(Math.round((3.5 / 40) * 60));
    expect(t.fuelL).toBeCloseTo(0.28, 2);
    expect(travelCost("tanke", "tanke", 6)!.distM).toBe(0);
  });
  test("starting car C1 sits at the workshop", () => {
    expect(activeCar(newCareer()).carId).toBe(BEATER_ID);
  });
});

describe("review #201", () => {
  const wetDay = (seed: number) => {
    for (let d = 1; d < 200; d++) if (weatherOf(seed, d).kind === "wet") return d;
    return 0;
  };
  const dryDay = (seed: number) => {
    for (let d = 1; d < 200; d++) if (weatherOf(seed, d).kind !== "wet") return d;
    return 0;
  };
  test("a wet day makes a wet race for everyone; a dry day leaves it, the rain qualifying stays wet", () => {
    const drag = EVENTS.find((e) => e.id === "drag1")!;
    const quali = EVENTS.find((e) => e.id === "quali5")!;
    expect(raceToday(drag, { seed: 5, day: wetDay(5), minute: 600 }).surface).toBe("wet");
    expect(raceToday(drag, { seed: 5, day: dryDay(5), minute: 600 }).surface).toBeUndefined();
    expect(raceToday(quali, { seed: 5, day: dryDay(5), minute: 600 }).surface).toBe("wet");
  });
  test("warm only shortly after a drive; minutes count over midnight", () => {
    expect(absMinute({ day: 2, minute: 10 }) - absMinute({ day: 1, minute: 23 * 60 + 50 })).toBe(20);
    expect(WARM_MIN).toBeGreaterThan(10);
    expect(WARM_MIN).toBeLessThanOrEqual(60);
  });
  test("every race type has its venue on the map; rescue prices are set", () => {
    for (const v of Object.values(VENUE)) expect(PLACES.some((p) => p.id === v)).toBe(true);
    expect(CAN_L).toBeGreaterThan(0);
    expect(TOW_EUR).toBeGreaterThan(50);
  });
  test("map labels do not overlap each other (rough box: 1,55 units per character at font 3)", () => {
    const box = (p: (typeof PLACES)[number]) => {
      const w = p.name.length * 1.55;
      const x0 = p.label[2] === "middle" ? p.label[0] - w / 2 : p.label[2] === "end" ? p.label[0] - w : p.label[0];
      return { x0, x1: x0 + w, y0: p.label[1] - 2.6, y1: p.label[1] + 0.6 };
    };
    for (const a of PLACES) {
      const A = box(a);
      expect(A.x0).toBeGreaterThanOrEqual(0);
      expect(A.x1).toBeLessThanOrEqual(100);
      for (const b of PLACES) {
        if (a === b) continue;
        const B = box(b);
        expect(A.x1 < B.x0 || B.x1 < A.x0 || A.y1 < B.y0 || B.y1 < A.y0).toBe(true);
        // and not over another place's pin (radius 3,4)
        expect(b.x + 3.4 < A.x0 || b.x - 3.4 > A.x1 || b.y + 3.4 < A.y0 || b.y - 3.4 > A.y1).toBe(true);
      }
    }
  });
});
