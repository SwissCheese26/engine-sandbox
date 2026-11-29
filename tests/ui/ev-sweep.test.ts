// Curve recorder for electric cars: the motors' full-load curve at the reference shaft (recorder.ts evSweep).
import { expect, test } from "bun:test";
import { evSystemPowerKw } from "../../src/core/index.ts";
import type { EvConfig } from "../../src/core/index.ts";
import { VEHICLE_LIBRARY } from "../../src/data/vehicle-library.ts";
import { evSweep, makeRun } from "../../src/ui/recorder.ts";

const evs = VEHICLE_LIBRARY.filter((c) => c.setup.ev && !c.setup.hybrid);

test("every library EV gets a curve: torque falls with speed, power peaks at the system power", () => {
  expect(evs.length).toBeGreaterThan(3);
  for (const car of evs) {
    const ev = car.setup.ev as EvConfig;
    const pts = evSweep(ev);
    expect(pts.length).toBeGreaterThan(20);
    for (let i = 1; i < pts.length; i++) expect(pts[i]!.torqueNm).toBeLessThanOrEqual(pts[i - 1]!.torqueNm + 1e-6);
    const run = makeRun(car.name, pts);
    expect(run.peakPower.powerKw).toBeLessThanOrEqual(evSystemPowerKw(ev) + 1e-6);
    expect(run.peakPower.powerKw).toBeGreaterThan(0.9 * evSystemPowerKw(ev));
  }
});
