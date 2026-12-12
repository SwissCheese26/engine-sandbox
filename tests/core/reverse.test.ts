// Reverse gear (issue #126): signed vehicle speed, R per gearbox / motor direction, engaging only at standstill,
// electronic reverse limit, gradients both ways, distance on |v|, no 0–100 / Vmax records backwards.
import { expect, test } from "bun:test";
import { REVERSE_LIMIT_KMH } from "../../src/core/drivetrain.ts";
import { EV_LIBRARY } from "../../src/data/ev-library.ts";
import { cruiseRig } from "./cruise-rig.ts";
import { evRig } from "./ev-run.ts";

type Rig = ReturnType<typeof cruiseRig>;
const run = (r: Rig, s: number, pedal = 0, brake = 0) => {
  for (let i = 0; i < s * 60; i++) r.step(pedal, brake);
};
const v = (r: Rig) => r.sim.state.vehicleSpeedMs ?? 0;
/** Stopped, N engaged, then ▼ once more: R. */
const intoReverse = (r: Rig) => {
  r.dt.setAutoHold(false);
  r.dt.setParkingBrake(false);
  while (r.dt.state.gear > 0 && !r.dt.state.reverse) {
    r.dt.shift(-1);
    run(r, 0.5, 0, 1);
  }
  r.dt.shift(-1);
};

test("manual: ▼ from N at standstill engages R, the car drives backwards and the display shows R and |v|", () => {
  const r = cruiseRig("car-vw-golf6-tdi");
  intoReverse(r);
  expect(r.dt.state.reverse).toBe(true);
  expect(r.dt.gearLabel()).toBe("R");
  run(r, 4, 0.3);
  expect(v(r)).toBeLessThan(-1);
  expect(Math.abs(r.dt.state.speedKmh + v(r) * 3.6)).toBeLessThan(0.5); // |v| of the last frame
  // ▲ out of R goes to N
  r.dt.shift(1);
  expect(r.dt.state.reverse).toBe(false);
  expect(r.dt.state.gear).toBe(0);
});

test("reverse up a 10 % hill (nose downhill), with the Auto-Hold holding it backwards on the slope", () => {
  for (const id of ["car-vw-golf6-tdi", "car-vw-golf7-gti", "car-bmw-530d-e60"]) {
    const r = cruiseRig(id);
    r.dt.setEnvironment({ gradePct: -10 });
    intoReverse(r);
    run(r, 8, 0.5);
    expect(v(r)).toBeLessThan(-1);
    // brake to a stop: Auto-Hold grabs, the car stays on the slope, then drives off backwards again
    r.dt.setAutoHold(true);
    run(r, 4, 0, 1);
    run(r, 2, 0, 0);
    expect(Math.abs(v(r))).toBeLessThan(0.05);
    expect(r.dt.state.parkingBrake).toBe(true);
    run(r, 6, 0.6);
    expect(v(r)).toBeLessThan(-1);
  }
});

test("in N the car rolls back down an uphill slope (gravity); with 1st engaged it is held (hill-hold)", () => {
  const r = cruiseRig("car-vw-golf6-tdi");
  r.dt.setAutoHold(false);
  r.dt.setParkingBrake(false);
  r.dt.setEnvironment({ gradePct: 12 });
  run(r, 2, 0, 1);
  r.dt.shift(-1);
  run(r, 0.5, 0, 1);
  expect(r.dt.state.gear).toBe(0);
  r.dt.setPosition(500);
  run(r, 0.1);
  const x0 = r.dt.state.positionM!;
  run(r, 4);
  expect(v(r)).toBeLessThan(-2);
  expect(r.dt.state.positionM!).toBeLessThan(x0);
  // engaging 1st while rolling backwards is refused
  r.dt.shift(1);
  run(r, 0.5);
  expect(r.dt.state.gear).toBe(0);
});

test("engaging R while rolling forward is refused (▼ in N and setReverse)", () => {
  const r = cruiseRig("car-vw-golf6-tdi");
  r.accelerateTo(20);
  r.dt.shift(-1);
  run(r, 0.5);
  expect(r.dt.state.gear).toBe(0);
  expect(r.dt.state.speedKmh).toBeGreaterThan(5);
  r.dt.shift(-1);
  expect(r.dt.setReverse(true)).toBe(false);
  expect(r.dt.state.reverse).toBe(false);
});

test("motorcycles have no reverse", () => {
  const r = cruiseRig("moto-honda-cbr1000rr-sc59");
  expect(r.dt.canReverse).toBe(false);
  expect(r.dt.setReverse(true)).toBe(false);
});

test("the reverse speed is limited: electronically on automatics and EVs, by the limiter on a manual", () => {
  for (const id of ["car-vw-golf7-gti", "car-bmw-530d-e60"]) {
    const r = cruiseRig(id);
    intoReverse(r);
    let max = 0;
    for (let i = 0; i < 25 * 60; i++) {
      r.step(1);
      max = Math.max(max, -v(r) * 3.6);
    }
    expect(max).toBeGreaterThan(REVERSE_LIMIT_KMH - 5);
    expect(max).toBeLessThan(REVERSE_LIMIT_KMH + 5); // governor overshoot of the launch
    expect(-v(r) * 3.6).toBeLessThan(REVERSE_LIMIT_KMH + 1.5); // settled
    expect(r.dt.state.maxSpeedKmh).toBeLessThan(1); // no Vmax record backwards
    expect(r.dt.state.t0to100Running).toBeNull();
  }
  // manual: no electronic limit, the engine's limiter in R caps it (rpm = v/r · i_R · i_A)
  const m = cruiseRig("car-vw-golf6-tdi");
  intoReverse(m);
  expect(m.dt.reverseLimitKmh()).toBeNull();
  run(m, 25, 1);
  const rpmPerMs = (m.dt.state.ratio * m.dt.state.finalDrive * 30) / Math.PI / m.dt.vehicle.wheelRadiusM;
  expect(-v(m)).toBeLessThan((m.cfg.revLimitRpm * 1.02) / rpmPerMs);
  // EV: motors reversed, electronic limit
  const e = evRig(EV_LIBRARY[0]!);
  for (let i = 0; i < 30; i++) e.step(0, 1);
  expect(e.dt.setReverse(true)).toBe(true);
  expect(e.dt.gearLabel()).toBe("R");
  let emax = 0;
  for (let i = 0; i < 20 * 60; i++) emax = Math.max(emax, -(e.step(1).vehicleSpeedMs ?? 0) * 3.6);
  expect(emax).toBeGreaterThan(REVERSE_LIMIT_KMH - 5);
  expect(emax).toBeLessThan(REVERSE_LIMIT_KMH + 5);
  expect(-(e.sim.state.vehicleSpeedMs ?? 0) * 3.6).toBeLessThan(REVERSE_LIMIT_KMH + 1.5);
  expect(e.sim.state.ev!.kwhPer100).not.toBeLessThan(0);
});

test("distance accounting: odometer and trip count |distance|, the route position runs backwards", () => {
  const r = cruiseRig("car-vw-golf6-tdi");
  intoReverse(r);
  r.dt.setPosition(500);
  const km0 = r.trip.data.total.km;
  const x0 = r.dt.state.positionM!;
  run(r, 10, 0.3);
  const back = x0 - r.dt.state.positionM!;
  expect(back).toBeGreaterThan(10);
  expect((r.trip.data.total.km - km0) * 1000).toBeCloseTo(back, 0);
  expect(r.trip.data.tripA.km).toBeGreaterThan(0);
});

test("10 % uphill in 1st / D with Auto-Hold off: clutch open rolls back, a converter creeps against it; Auto-Hold holds", () => {
  const roll = (id: string, autoHold: boolean) => {
    const r = cruiseRig(id);
    r.dt.setEnvironment({ gradePct: 10 });
    r.dt.setAutoHold(autoHold);
    r.dt.setParkingBrake(autoHold);
    run(r, 3);
    return { r, kmh: v(r) * 3.6 };
  };
  // manual and DSG: clutch open at standstill without gas, gravity wins (m·g·sin θ ≈ 0.1·m·g)
  for (const id of ["car-vw-golf6-tdi", "car-vw-golf7-gti"]) {
    const { r, kmh } = roll(id, false);
    expect(kmh).toBeLessThan(-3);
    expect(r.dt.state.gear).toBe(1);
    expect(r.sim.state.running).toBe(true);
    // gas: the clutch bites, the slipping clutch stops the roll and the car climbs, no stall
    run(r, 6, 0.6);
    expect(v(r)).toBeGreaterThan(1);
    expect(r.sim.state.running).toBe(true);
    // Auto-Hold on (default): held as before
    expect(Math.abs(roll(id, true).kmh)).toBeLessThan(0.1);
  }
  // converter (530d, ZF 8HP): stall creep force at idle beats 10 % – no rollback
  expect(roll("car-bmw-530d-e60", false).kmh).toBeGreaterThan(0);
});

test("in R the uphill route position stops at 0 (no wrap to the top of the climb)", () => {
  const r = cruiseRig("car-vw-golf6-tdi");
  r.dt.setEnvironment({ terrain: "uphill" });
  intoReverse(r);
  run(r, 6, 0.3);
  expect(r.dt.state.positionM!).toBe(0);
});
