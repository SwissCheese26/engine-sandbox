// Eigenes Design aus Foto (#158): colour extraction and dial count on synthetic clusters (pure pixel arrays), theme
// validation, storage and the design registry.
import { beforeEach, describe, expect, test } from "bun:test";
import { MAX_PHOTO_BYTES, analysePhoto, checkPhotoFile, countDials, rgb } from "../../src/ui/layouts/photo-analysis.ts";
import { CUSTOM_DESIGNS_KEY, deleteCustomDesign, loadCustomDesigns, newCustomId, putCustomDesign, renameCustomDesign, validateCustomDesign, validateCustomDesigns } from "../../src/ui/custom-designs.ts";
import { dialTheme, gaugeKind, isCockpitChoice, layoutOf, resolveDesign, type CustomDesign } from "../../src/ui/layouts/designs.ts";

type C = [number, number, number];
/** A cluster: housing, n round black faces with a white ring and ticks and a needle. */
function cluster(n: number, o: { housing: C; face: C; light: C; needle: C; w?: number; h?: number }) {
  const w = o.w ?? 96 * n;
  const h = o.h ?? 96;
  const data = new Uint8ClampedArray(w * h * 4);
  const r = 0.4 * Math.min(h, w / n);
  const put = (x: number, y: number, c: C) => data.set([...c, 255], (y * w + x) * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      put(x, y, o.housing);
      for (let k = 0; k < n; k++) {
        const cx = (w / n) * (k + 0.5);
        const cy = h / 2;
        const d = Math.hypot(x - cx, y - cy);
        const a = Math.atan2(y - cy, x - cx);
        if (d > r) continue;
        let c = o.face;
        if (d > r - 3) c = o.light; // ring
        else if (d > r - 9 && Math.abs(((a * 12) / Math.PI) % 1) < 0.25) c = o.light; // ticks
        // needle towards upper right, 3 px wide
        const along = ((x - cx) - (y - cy)) * Math.SQRT1_2;
        const across = Math.abs((x - cx) + (y - cy)) * Math.SQRT1_2;
        if (along > -4 && along < r - 6 && across < 1.6) c = o.needle;
        put(x, y, c);
      }
    }
  }
  return { data, width: w, height: h };
}

const near = (hex: string, c: C, tol = 40) => {
  const v = rgb(hex);
  return Math.hypot(v[0] - c[0], v[1] - c[1], v[2] - c[2]) < tol;
};

describe("Farbanalyse", () => {
  const RED: C = [230, 20, 20];
  test("rote Zeiger, schwarze Blätter, weiße Ziffern, zwei Instrumente", () => {
    const a = analysePhoto(cluster(2, { housing: [34, 34, 36], face: [0, 0, 0], light: [245, 245, 245], needle: RED }));
    expect(near(a.colors.face, [0, 0, 0])).toBe(true);
    expect(near(a.colors.housing, [34, 34, 36])).toBe(true);
    expect(near(a.colors.light, [245, 245, 245])).toBe(true);
    expect(near(a.colors.needle, RED)).toBe(true);
    expect(near(a.colors.redline, RED)).toBe(true);
    expect(a.dials).toBe(2);
    expect(a.brightness).toBeLessThan(0.35);
    expect(a.contrast).toBeGreaterThan(0.1);
    expect(a.dial.glow).toBeGreaterThan(0);
  });
  test("helles Blatt mit orangem Zeiger: kein Leuchten, Ziffern dunkel", () => {
    const a = analysePhoto(cluster(2, { housing: [20, 20, 20], face: [235, 232, 220], light: [10, 10, 10], needle: [255, 120, 0] }));
    expect(near(a.colors.face, [235, 232, 220])).toBe(true);
    expect(near(a.colors.needle, [255, 120, 0])).toBe(true);
    expect(a.dial.glow).toBe(0);
  });
  test("Anzahl der Rundinstrumente 1, 2 und 3", () => {
    for (const n of [1, 2, 3]) expect(countDials(cluster(n, { housing: [40, 40, 40], face: [0, 0, 0], light: [255, 255, 255], needle: RED }))).toBe(n);
  });
  test("leeres Bild bleibt robust", () => {
    const a = analysePhoto({ data: new Uint8ClampedArray(8 * 8 * 4).fill(128), width: 8, height: 8 });
    expect(a.dials).toBe(1);
    expect(a.colors.face).toMatch(/^#[0-9a-f]{6}$/);
  });
});

test("Dateiprüfung: nur Bilder, höchstens 20 MB", () => {
  expect(checkPhotoFile({ type: "image/jpeg", size: 3e6 })).toBeNull();
  expect(checkPhotoFile({ type: "application/pdf", size: 1000 })).toBe("type");
  expect(checkPhotoFile({ type: "", size: 1000 })).toBe("type");
  expect(checkPhotoFile({ type: "image/png", size: MAX_PHOTO_BYTES + 1 })).toBe("size");
});

describe("Prüfen und Speichern", () => {
  const mem = new Map<string, string>();
  beforeEach(() => {
    mem.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };
  });
  const design = (): CustomDesign => ({
    id: newCustomId(), name: "Mein A1", dials: 2,
    colors: { housing: "#111111", face: "#000000", ring: "#888888", light: "#ffffff", dim: "#999999", needle: "#ff0000", redline: "#ee0000" },
    dial: { needle: "tip", ring: "chrome", numeralWeight: 600, numeralScale: 1, glow: 4, minorTicks: true },
  });

  test("Validierung: ungültige Felder fallen zurück, ohne gültige Id kein Design", () => {
    expect(validateCustomDesign({ id: "classic" })).toBeNull();
    expect(validateCustomDesign({ id: "custom-<x>" })).toBeNull();
    const v = validateCustomDesign({ id: "custom-ab1", name: "  ", dials: 7, colors: { face: "red", needle: "#AABBCC" }, dial: { needle: "x", glow: 99, numeralWeight: 1234 } })!;
    expect(v.name).toBe("Eigenes Design");
    expect(v.dials).toBe(2);
    expect(v.colors.face).toMatch(/^#[0-9a-f]{6}$/);
    expect(v.colors.needle).toBe("#aabbcc");
    expect(v.dial.needle).toBe("taper");
    expect(v.dial.glow).toBe(12);
    expect(v.dial.numeralWeight).toBe(800);
    expect(validateCustomDesigns([{ id: "custom-a" }, { id: "custom-a" }, 5, null])).toHaveLength(1);
  });

  test("Speichern, Umbenennen, Löschen; kein Foto im Speicher", () => {
    const d = design();
    expect(putCustomDesign(d)).toBe(true);
    expect(mem.get(CUSTOM_DESIGNS_KEY)).not.toMatch(/data:|base64|blob:/);
    expect(loadCustomDesigns()[0]!.name).toBe("Mein A1");
    renameCustomDesign(d.id, "Rot");
    expect(loadCustomDesigns()[0]!.name).toBe("Rot");
    // registry: the design is a choice, a skin of "classic" with its own DialTheme and round gauges
    expect(isCockpitChoice(d.id)).toBe(true);
    expect(resolveDesign(d.id, "car")).toBe(d.id);
    expect(layoutOf(d.id)).toBe("classic");
    expect(dialTheme(d.id).ring).toBe("chrome");
    expect(gaugeKind(d.id)).toBe("dial");
    deleteCustomDesign(d.id);
    expect(loadCustomDesigns()).toHaveLength(0);
    expect(resolveDesign(d.id, "car")).toBe("classic");
  });

  test("kaputter Speicher und volle Liste", () => {
    mem.set(CUSTOM_DESIGNS_KEY, "{kaputt");
    expect(loadCustomDesigns()).toEqual([]);
    for (let i = 0; i < 12; i++) expect(putCustomDesign({ ...design(), id: `custom-n${i}` })).toBe(true);
    expect(putCustomDesign({ ...design(), id: "custom-voll" })).toBe(false);
  });
});
