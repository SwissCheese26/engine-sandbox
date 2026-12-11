// Battery preconditioning and drag mode (issue #145, electric.md §3.6).
import { describe, expect, test } from "bun:test";
import { PRECOND_READY_C, PRECOND_TARGET_C, packResistance } from "../../src/core/index.ts";
import type { EvDriveMode } from "../../src/core/index.ts";
import { EV_LIBRARY } from "../../src/data/ev-library.ts";
import { driveEv, evRig, ROLLOUT_M } from "./ev-run.ts";

const plaid = EV_LIBRARY.find((c) => c.id === "ev-tesla-model-s-plaid")!;

/** Cold car at `ambientC`; with `pre` it stands with "Akku vorheizen" on until the pack is ready. */
function coldRig(ambientC: number, pre: boolean, mode: EvDriveMode = "plaid") {
  const r = evRig(plaid, mode);
  Object.assign(r.inp, { startWarm: false, ambientC, evPrecondition: pre });
  let waitS = 0;
  if (pre || mode === "drag") while (!r.step(0, 1).ev!.precondReady && waitS < 3 * 3600) waitS += 1 / 60;
  for (let i = 0; i < 30; i++) r.step(0, 1);
  return { ...r, waitS };
}

/** Full throttle for `s` seconds: 0–100 with 1-ft rollout and peak shaft power. */
function launch(r: ReturnType<typeof coldRig>, s = 6) {
  let t = 0, dist = 0, tRoll: number | null = null, t100: number | null = null, peakKw = 0;
  for (let i = 0; i < s * 60; i++) {
    const st = r.step(1);
    t += r.h;
    dist += (st.vehicleSpeedMs ?? 0) * r.h;
    if (tRoll === null && dist >= ROLLOUT_M) tRoll = t;
    if (t100 === null && r.dt.state.speedKmh >= 100) t100 = t;
    peakKw = Math.max(peakKw, st.powerKw);
  }
  return { t100: t100! - tRoll!, peakKw };
}

describe("Akku vorheizen (#145)", () => {
  test("internal resistance rises in the cold (Arrhenius)", () => {
    const b = plaid.setup.ev!.battery;
    expect(packResistance(b, -5) / packResistance(b, 25)).toBeGreaterThan(2.3);
    expect(packResistance(b, PRECOND_TARGET_C)).toBeLessThan(packResistance(b, 25) * 0.5);
  });

  const cold = coldRig(-5, false);
  const pre = coldRig(-5, true);
  const coldRun = launch(cold);
  const preRun = launch(pre);

  test("Plaid at −5 °C: a cold pack is measurably slower 0–100 than a preconditioned one", () => {
    expect(cold.sim.battery.tempC).toBeLessThan(5);
    expect(coldRun.t100).toBeGreaterThan(preRun.t100 + 0.2);
    expect(coldRun.peakKw).toBeLessThan(preRun.peakKw * 0.75);
  });

  test("heating takes realistic minutes and drains the pack", () => {
    // 3 × 4.5 kW into ≈ 625 kJ/K: −5 → 52 °C ≈ 45 min (Tesla: 20 … 45 min), ≈ 9 % SoC
    expect(pre.waitS / 60).toBeGreaterThan(30);
    expect(pre.waitS / 60).toBeLessThan(50);
    const e = pre.sim.state.ev!;
    expect(e.precondC).toBe(PRECOND_TARGET_C);
    expect(e.precondReady).toBe(true);
    expect(cold.sim.state.ev!.soc - e.soc).toBeGreaterThan(0.05);
  });

  test("Vorspulen: ends at the ready temperature with the integrated heating energy of the simulation", () => {
    // ignition off: only the heater draws from the pack, as in fastForwardPrecondition()
    const rig = () => {
      const r = evRig(plaid, "plaid");
      Object.assign(r.inp, { ignition: false, startWarm: false, ambientC: -5, evPrecondition: true });
      r.step(0, 1);
      return r;
    };
    const sim = rig();
    let simS = 0;
    while (!sim.step(0, 1).ev!.precondReady) simS += sim.h;
    const ff = rig();
    const soc0 = ff.sim.battery.soc;
    const skipped = ff.sim.fastForwardPrecondition();
    expect(ff.sim.battery.tempC).toBeGreaterThanOrEqual(PRECOND_READY_C);
    expect(ff.sim.battery.tempC).toBeCloseTo(sim.sim.battery.tempC, 1);
    expect(ff.step(0, 1).ev!.precondReady).toBe(true);
    expect(Math.abs(skipped - simS) / simS).toBeLessThan(0.01);
    const dSim = soc0 - sim.sim.battery.soc;
    expect(Math.abs(soc0 - ff.sim.battery.soc - dSim) / dSim).toBeLessThan(0.01);
    expect(ff.sim.fastForwardPrecondition()).toBe(0);
  }, 60_000);

  test("drag mode: higher peak than a plain warm start, derates after repeated launches", () => {
    const warm = driveEv(plaid, 10);
    const r = coldRig(20, false, "drag");
    const peaks: number[] = [];
    for (let n = 0; n < 15; n++) {
      peaks.push(launch(r, 10).peakKw);
      while (r.dt.state.speedKmh > 0.5) r.step(0, 1);
      for (let i = 0; i < 20 * 60; i++) r.step(0, 1);
    }
    expect(peaks[0]!).toBeGreaterThan(warm.peakKw * 1.02);
    expect(Math.min(...peaks.slice(0, 3))).toBeGreaterThan(peaks[0]! * 0.98);
    expect(peaks[14]!).toBeLessThan(peaks[0]! * 0.9);
    expect(r.sim.battery.tempC).toBeGreaterThan(55);
  }, 60_000);

  test("factory library 0–100 at 20 °C is unchanged (values of origin/main before #145)", () => {
    const t = (id: string) => driveEv(EV_LIBRARY.find((c) => c.id === id)!, 6).t100Rollout!;
    expect(t("ev-tesla-model-s-plaid")).toBeCloseTo(2.55, 3);
    expect(t("ev-tesla-model-s-lr")).toBeCloseTo(3.4, 3);
  });
});
