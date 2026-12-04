// #174: a hybrid tuned on the Werkbank (E-Tuner) in "Nur Verbrenner" is not capped below its untuned Vmax: the
// E-Tuner's parts neither cap nor boost the engine-driven car, and the limiter slider reaches past it.
import { describe, expect, test } from "bun:test";
import { HYBRID_LIBRARY } from "../../src/data/hybrid-library.ts";
import { TUNING_LIMITS, evTuningOf, fastestTuning, maxTuning, tuneEv, type EvTuning } from "../../src/data/ev-tuning.ts";
import type { LibraryCar } from "../../src/data/vehicle-library.ts";
import { driveHybrid } from "./hybrid-run.ts";

const ids = ["hy-bmw-330e-g20", "hy-vw-golf-8-gte", "hy-toyota-prius-4", "hy-ferrari-sf90"];
const tuned = (car: LibraryCar, tuning: EvTuning): LibraryCar => {
  const t = tuneEv(car.setup.ev!, tuning, car.setup.vehicle.wheelRadiusM);
  // as the app applies it (App.applyTuned): motors and battery, mass; a hybrid keeps its own Vmax limiter
  return { ...car, setup: { ...car.setup, ev: t.ev, vehicle: { ...car.setup.vehicle, massKg: car.setup.vehicle.massKg + t.deltaKg } } };
};

describe("tuned hybrid in Nur Verbrenner (#174)", () => {
  for (const id of ids) {
    const car = HYBRID_LIBRARY.find((c) => c.id === id)!;
    test(`${car.name}: tuned Vmax not below the untuned one, limiter slider reaches it`, () => {
      const base = driveHybrid({ ...car, setup: { ...car.setup, speedLimitKmh: null } }, 90, "ice");
      expect(base.dt.rpmVmaxKmh).toBeGreaterThanOrEqual(base.vmax - 1);
      const free = { ...car, setup: { ...car.setup, speedLimitKmh: null } };
      // stronger motors and inverter, faster rotors (little extra mass): the engine-driven Vmax stays
      const f = evTuningOf(car.setup.ev!, car.setup.tyre.type);
      const r = driveHybrid(tuned(free, { ...f, motorScale: TUNING_LIMITS.motorScale.max, currentScale: 2, maxRpm: TUNING_LIMITS.maxRpm.max }), 90, "ice");
      expect(r.vmax).toBeGreaterThan(base.vmax - 8);
      expect(r.dt.rpmVmaxKmh).toBeGreaterThan(base.vmax - 8);
      // "Maximum" and the fastest setup (p2: the motors turn with the crank or an axle): up to a tonne of battery
      // costs speed through rolling resistance, but nothing caps the car near 100 km/h, and the engine alone never
      // goes faster than untuned (the extra motors must not multiply its torque). A power-split's MG2 is geared to
      // the wheels: a shorter E-Tuner reduction lowers its rotor speed limit, that is physics.
      if (car.setup.hybrid!.topology === "p2") {
        for (const t of [maxTuning(car.setup.tyre.type), fastestTuning(car.setup)]) {
          const m = driveHybrid(tuned(free, t), 90, "ice");
          expect(m.vmax).toBeGreaterThan(Math.min(150, base.vmax - 8));
          expect(m.vmax).toBeLessThan(base.vmax + 8);
        }
      }
    }, 60_000);
  }
});
