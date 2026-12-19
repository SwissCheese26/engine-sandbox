import { describe, expect, test } from "bun:test";
import { CHARGERS, ChargeSession, chargePowerKw, chargeTempFactor, simulateCharge } from "../../src/core/index.ts";
import { EV_CHARGING, EV_LIBRARY } from "../../src/data/ev-library.ts";
import { HYBRID_LIBRARY } from "../../src/data/hybrid-library.ts";

// Charging curve (#108, electric.md §7): 10 → 80 % with a preconditioned pack (40 °C) at the best charger the car
// can use, within ±15 % of the sourced time (chargeFactory).
const evOf = (id: string) => [...EV_LIBRARY, ...HYBRID_LIBRARY].find((c) => c.id === id)!.setup.ev!;
const best = (id: string) => (evOf(id).battery.seriesCells > 150 ? "hpc350" : "sc-v3");

describe("charging curve per car", () => {
  for (const [id, c] of Object.entries(EV_CHARGING)) {
    test(`${id}: 10 → 80 % ≈ ${c.chargeFactory.min10to80} min`, () => {
      const r = simulateCharge(evOf(id), best(id), 0.1, 0.8, 40);
      expect(r.soc).toBeGreaterThanOrEqual(0.799);
      expect(r.t / 60).toBeGreaterThan(c.chargeFactory.min10to80 * 0.85);
      expect(r.t / 60).toBeLessThan(c.chargeFactory.min10to80 * 1.15);
    });
  }
  test("Model Y on a V3 Supercharger: 25 … 30 min", () => {
    const m = simulateCharge(evOf("ev-tesla-model-y-performance"), "sc-v3", 0.1, 0.8, 40).t / 60;
    expect(m).toBeGreaterThan(25);
    expect(m).toBeLessThan(30);
  });
  test("taper: high below 50 %, steep fall above 80 %", () => {
    const ev = evOf("ev-tesla-model-s-plaid");
    const at = (soc: number) => chargePowerKw(ev, CHARGERS["sc-v3"], soc, 40).kw;
    expect(at(0.15)).toBeGreaterThan(230);
    expect(at(0.85)).toBeLessThan(at(0.5) * 0.6);
    expect(at(0.98)).toBeLessThan(25);
  });
});

describe("temperature, charger and voltage", () => {
  test("a cold pack charges slower; it warms while it charges", () => {
    const ev = evOf("ev-tesla-model-s-plaid");
    const warm = simulateCharge(ev, "sc-v3", 0.1, 0.8, 40, 0);
    const cold = simulateCharge(ev, "sc-v3", 0.1, 0.8, -5, -5);
    expect(cold.t).toBeGreaterThan(warm.t * 1.2);
    expect(cold.tempC).toBeGreaterThan(15);
    expect(chargeTempFactor(0)).toBeLessThan(0.3);
    expect(chargeTempFactor(40)).toBe(1);
  });
  test("a 400-V car is current-limited at the 350-kW HPC (500 A)", () => {
    const r = chargePowerKw(evOf("ev-tesla-model-s-plaid"), CHARGERS.hpc350, 0.15, 40);
    expect(r.kw).toBeLessThan(220);
    expect(r.limit).toBe("charger");
  });
  test("an 800-V car at a 400-V charger needs the booster", () => {
    const r = chargePowerKw(evOf("ev-lucid-air-sapphire"), CHARGERS["sc-v3"], 0.3, 40);
    expect(r.limit).toBe("voltage");
    expect(r.kw).toBeLessThanOrEqual(100);
  });
  test("AC 11 kW: ≈ 6 … 8 h for 70 % of a 100-kWh pack", () => {
    const h = simulateCharge(evOf("ev-tesla-model-s-lr"), "ac11", 0.1, 0.8, 20).t / 3600;
    expect(h).toBeGreaterThan(6);
    expect(h).toBeLessThan(8);
  });
  test("plug-in hybrid: AC only, no DC", () => {
    const ev = evOf("hy-vw-golf-8-gte");
    expect(chargePowerKw(ev, CHARGERS.dc150, 0.3, 25)).toEqual({ kw: 0, limit: "no-dc" });
    expect(chargePowerKw(ev, CHARGERS.ac11, 0.3, 25).kw).toBeCloseTo(3.6, 5);
  });
});

describe("session", () => {
  test("cost = billed kWh × price, billed > stored (losses)", () => {
    const r = simulateCharge(evOf("ev-vw-id3-pro-performance"), "dc150", 0.1, 0.8, 30);
    expect(r.gridKwh).toBeGreaterThan(r.packKwh);
    expect(r.costEur).toBeCloseTo(r.gridKwh * CHARGERS.dc150.priceEurKwh, 6);
    expect(r.packKwh).toBeGreaterThan(40);
  });
  test("step-by-step and Vorspulen give the same result; minutesTo agrees", () => {
    const ev = evOf("ev-tesla-model-s-plaid");
    const a = new ChargeSession(ev, "sc-v3", { soc: 0.1, tempC: 35 });
    const eta = a.minutesTo(0.8);
    while (!a.state.done) a.step(7);
    const b = new ChargeSession(ev, "sc-v3", { soc: 0.1, tempC: 35 }).fastForward();
    expect(Math.abs(a.state.t - b.t)).toBeLessThan(2);
    expect(a.state.gridKwh).toBeCloseTo(b.gridKwh, 1);
    expect(eta).toBeCloseTo(b.t / 60, 1);
    expect(b.points.length).toBeGreaterThan(20);
  });
});

// review #197: the pack leaves the charger warm; setSoc(soc, tempC) hands that to the drive (electric.md §7.4)
import { EvSimulator, defaultInputs } from "../../src/core/index.ts";
describe("charge result into the drive", () => {
  test("setSoc keeps the charged pack temperature through the first step", () => {
    const ev = evOf("ev-tesla-model-s-plaid");
    const r = simulateCharge(ev, "sc-v3", 0.1, 0.8, 0, 0);
    expect(r.tempC).toBeGreaterThan(15);
    const sim = new EvSimulator(structuredClone(ev));
    sim.setSoc(r.soc, r.tempC);
    sim.step(1 / 60, { ...defaultInputs(), ambientC: 0 });
    expect(sim.state.ev!.batteryC).toBeCloseTo(r.tempC, 0);
    expect(sim.state.ev!.soc).toBeCloseTo(0.8, 2);
    // without a temperature the first step still starts at the ambient temperature
    const cold = new EvSimulator(structuredClone(ev));
    cold.setSoc(0.8);
    cold.step(1 / 60, { ...defaultInputs(), ambientC: 0 });
    expect(cold.state.ev!.batteryC).toBeCloseTo(0, 0);
  });
});
