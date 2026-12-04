import { describe, expect, test } from "bun:test";
import { VEHICLE_LIBRARY, libraryCar } from "../../src/data/vehicle-library.ts";
import { ENGINE_LIBRARY } from "../../src/data/engine-library.ts";
import { evTopSpeed, fastestTuning, matchingTyre, tuneEv } from "../../src/data/ev-tuning.ts";
import { tyreRatedKmh } from "../../src/core/index.ts";
import { driveOptionsHtml } from "../../src/ui/drive-choice.ts";
import { carItem, engineItem, fold, pickGroups, pickMatches } from "../../src/ui/pick-list.ts";

// Vehicle and engine lists (#153): search, brand groups, own entries first.
const cars = VEHICLE_LIBRARY.map((c) => carItem(c));
describe("pick list", () => {
  test("search ignores case and accents and matches name, brand, model and engine", () => {
    expect(fold("Citroën")).toBe("citroen");
    const bmw = pickGroups(cars, "BMW");
    expect(bmw.length).toBeGreaterThan(0);
    expect(bmw.every((g) => g.label === "BMW")).toBe(true);
    expect(pickGroups(cars, "golf gti").flatMap((g) => g.items).some((i) => i.id === "car-vw-golf7-gti")).toBe(true);
    // engine name
    expect(pickGroups(cars, "ea888").flatMap((g) => g.items).some((i) => i.id === "car-vw-golf7-gti")).toBe(true);
    expect(pickMatches(cars[0]!, "zzzz-none")).toBe(false);
  });
  test("grouped by brand A–Z, models A–Z inside; own entries first", () => {
    const groups = pickGroups([...cars, { id: "my-1", label: "Zeta", brand: "", cls: "car", mine: true }], "", "", "Eigene");
    expect(groups[0]!.label).toBe("Eigene");
    const brands = groups.slice(1).map((g) => g.label);
    expect(brands).toEqual([...brands].sort((a, b) => a.localeCompare(b, "de")));
    const vw = groups.find((g) => g.label === "VW")!;
    const names = vw.items.map((i) => i.label.replace(/^VW\s*/, ""));
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "de", { numeric: true })));
  });
  test("class filter keeps the classes apart", () => {
    const bikes = pickGroups(cars, "", "bike").flatMap((g) => g.items);
    expect(bikes.length).toBeGreaterThan(0);
    expect(bikes.every((i) => i.cls === "bike")).toBe(true);
    expect(pickGroups(ENGINE_LIBRARY.map(engineItem), "", "commercial").length).toBeGreaterThan(0);
  });
  test("drive list: search narrows, brand groups replace fuel groups", () => {
    const html = driveOptionsHtml("Werksantrieb", "toyota");
    expect(html).toContain('<optgroup label="Toyota">');
    expect(html).not.toContain('<optgroup label="BMW">');
  });
});

// E-Tuner "Maximum" (#150): the tyre index covers the tuned Vmax.
describe("matching tyre", () => {
  test("keeps a sufficient index, raises an insufficient one, (Y) above 300 km/h", () => {
    const t = { type: "uhp", size: { widthMm: 265, aspectPct: 35, rimInch: 21 }, speedIndex: "W" } as const;
    expect(matchingTyre(t, 250)).toBe(t);
    expect(matchingTyre(t, 280).speedIndex).toBe("Y");
    const y = matchingTyre(t, 420);
    expect(y.speedIndex).toBe("(Y)");
    expect(tyreRatedKmh(y)).toBeGreaterThanOrEqual(420);
  });
  test("Maximum on the Plaid ends on a tyre rated for its Vmax", () => {
    const plaid = libraryCar("ev-tesla-model-s-plaid");
    const tuned = tuneEv(plaid.setup.ev!, fastestTuning(plaid.setup), plaid.setup.vehicle.wheelRadiusM);
    const vmax = evTopSpeed(plaid.setup, tuned).kmh;
    expect(vmax).toBeGreaterThan(300);
    const fit = matchingTyre(plaid.setup.tyre, vmax);
    expect(tyreRatedKmh(fit)).toBeGreaterThanOrEqual(vmax);
  });
});
