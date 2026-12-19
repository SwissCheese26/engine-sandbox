import { expect, test } from "bun:test";
import { fartVoice, playFart } from "../../src/audio/fart.ts";

test("Furz-Modus: parameters stay in a silly but tasteful range", () => {
  for (const r of [0, 0.3, 0.7, 1, -1, 2]) {
    const v = fartVoice(r);
    expect(v.f0).toBeGreaterThan(v.f1);
    expect(v.f1).toBeGreaterThan(40);
    expect(v.durS).toBeGreaterThan(0.3);
    expect(v.durS).toBeLessThan(1.2);
    expect(v.cutoffHz).toBeLessThan(1500);
  }
});
test("Furz-Modus: no Web Audio, no crash", () => {
  expect(() => playFart(0.6)).not.toThrow();
});
