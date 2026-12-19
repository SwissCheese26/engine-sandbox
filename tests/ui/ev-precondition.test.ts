// "Akku vorheizen" button label and the ready toast (issue #145).
import { describe, expect, test } from "bun:test";
import type { EngineState, EvState } from "../../src/core/index.ts";
import { precondText } from "../../src/ui/ev-panel.ts";
import { toastInputs } from "../../src/ui/toasts.ts";

describe("Akku vorheizen UI (#145)", () => {
  test("button label: off, progress from the start temperature, ready", () => {
    expect(precondText({ batteryC: 23 }, Number.NaN, "°C")).toBe("Akku vorheizen");
    expect(precondText({ batteryC: 37.5, precondC: 52 }, 23, "°C")).toBe("Vorheizen 23 → 52 °C · 50 %");
    expect(precondText({ batteryC: 51, precondC: 52, precondReady: true }, 23, "°C")).toBe("Akku bereit · 51 °C");
  });

  test("a calm toast when the pack is ready", () => {
    const s = { damage: [], warnings: [], ev: { batteryC: 51.2, precondC: 52, precondReady: true } as Partial<EvState> } as unknown as EngineState;
    const t = toastInputs({ state: s, outOfFuel: false }).find((x) => x.key === "ev-precond-ready");
    expect(t?.severity).toBe("info");
  });
});

// review #197: Plaid streaks only on really hard launches, stronger with the acceleration
import { plaidStrength } from "../../src/ui/ev-panel.ts";
test("Plaid streaks: none up to 0.8 g, full from 1.4 g", () => {
  expect(plaidStrength(0.75)).toBe(0);
  expect(plaidStrength(0.8)).toBe(0);
  expect(plaidStrength(1.1)).toBeCloseTo(0.5, 5);
  expect(plaidStrength(2)).toBe(1);
});
