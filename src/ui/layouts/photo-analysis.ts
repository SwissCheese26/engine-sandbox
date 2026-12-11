// Eigenes Design aus Foto (#158): derives a cockpit design from a photo of a real cluster, locally and DOM-free.
// Honest, simple heuristics on a downscaled image (the caller draws it to a canvas, ≤ 96 px on the long side):
// k-means colours (deterministic farthest-point start, so a small red needle keeps its own cluster), roles by
// position/brightness/saturation, mean brightness and contrast, and the number of large round dials from the vertical
// extent of edges per column (each dial is a hump, gaps between dials are empty). The result is a starting point
// the player edits; it is no pixel copy and takes over no scale, font or logo.
import { DEFAULT_DIAL_THEME, type CustomColors, type DialTheme } from "./designs.ts";

export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}
type RGB = [number, number, number];

export interface Swatch {
  hex: string;
  /** Share of the pixels, 0…1. */
  share: number;
}

export interface PhotoAnalysis {
  colors: CustomColors;
  /** The colour clusters found, largest first. */
  palette: Swatch[];
  /** Mean relative luminance and its standard deviation, 0…1. */
  brightness: number;
  contrast: number;
  dials: 1 | 2 | 3;
  dial: DialTheme;
}

/** Largest picture accepted (a phone photo is 2–12 MB). */
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
/** Checks a picked file before decoding: "type" = not an image, "size" = over MAX_PHOTO_BYTES, null = fine. */
export function checkPhotoFile(f: { type: string; size: number }): "type" | "size" | null {
  if (!/^image\//.test(f.type)) return "type";
  return f.size > MAX_PHOTO_BYTES ? "size" : null;
}

export const hex = (c: RGB) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
export function rgb(h: string): RGB {
  const n = Number.parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lum = (c: RGB) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
const sat = (c: RGB) => {
  const mx = Math.max(...c);
  return mx === 0 ? 0 : (mx - Math.min(...c)) / mx;
};
/** Hue in degrees (0 = red). */
function hue([r, g, b]: RGB): number {
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const dist2 = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
export const mix = (a: string, b: string, t: number) => {
  const x = rgb(a);
  const y = rgb(b);
  return hex([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * t) as RGB);
};

/** k-means on RGB; farthest-point start from the first pixel's nearest dense colour, 10 rounds. Returns centres and labels. */
export function kmeans(px: RGB[], k: number): { centres: RGB[]; labels: Int32Array } {
  const centres: RGB[] = [px[0]!];
  const best = new Float64Array(px.length).fill(Infinity);
  while (centres.length < Math.min(k, px.length)) {
    const c = centres[centres.length - 1]!;
    let far = 0;
    for (let i = 0; i < px.length; i++) {
      best[i] = Math.min(best[i]!, dist2(px[i]!, c));
      if (best[i]! > best[far]!) far = i;
    }
    if (best[far]! < 100) break; // the rest is within ~10 RGB steps: no further colour
    centres.push([...px[far]!] as RGB);
  }
  const labels = new Int32Array(px.length);
  for (let round = 0; round < 10; round++) {
    const sum = centres.map(() => [0, 0, 0, 0] as [number, number, number, number]);
    for (let i = 0; i < px.length; i++) {
      let j = 0;
      for (let c = 1; c < centres.length; c++) if (dist2(px[i]!, centres[c]!) < dist2(px[i]!, centres[j]!)) j = c;
      labels[i] = j;
      const s = sum[j]!;
      s[0] += px[i]![0];
      s[1] += px[i]![1];
      s[2] += px[i]![2];
      s[3]++;
    }
    for (let c = 0; c < centres.length; c++) if (sum[c]![3]) centres[c] = [sum[c]![0]! / sum[c]![3]!, sum[c]![1]! / sum[c]![3]!, sum[c]![2]! / sum[c]![3]!];
  }
  return { centres, labels };
}

/**
 * Large round dials, 1–3: per column the vertical extent of edge pixels; a dial is a hump (wide in its middle), the
 * housing between dials has no edges. Humps above half the highest extent, at least 10 % of the width, are counted.
 */
export function countDials(p: Pixels): 1 | 2 | 3 {
  const { width: w, height: h, data } = p;
  const g = (x: number, y: number) => lum([data[(y * w + x) * 4]!, data[(y * w + x) * 4 + 1]!, data[(y * w + x) * 4 + 2]!]);
  const span = new Float64Array(w);
  for (let x = 0; x < w - 1; x++) {
    let top = -1;
    let bottom = -1;
    for (let y = 0; y < h - 1; y++) {
      const v = g(x, y);
      if (Math.abs(g(x + 1, y) - v) + Math.abs(g(x, y + 1) - v) > 0.12) {
        if (top < 0) top = y;
        bottom = y;
      }
    }
    span[x] = top < 0 ? 0 : bottom - top;
  }
  const max = Math.max(...span);
  if (max <= 0) return 1;
  let humps = 0;
  let run = 0;
  for (let x = 0; x <= w; x++) {
    if (x < w && span[x]! > 0.5 * max) run++;
    else {
      if (run >= 0.1 * w) humps++;
      run = 0;
    }
  }
  return Math.min(3, Math.max(1, humps)) as 1 | 2 | 3;
}

export function analysePhoto(p: Pixels): PhotoAnalysis {
  const { width: w, height: h, data } = p;
  const px: RGB[] = [];
  const border: number[] = [];
  const band = Math.max(1, Math.round(0.05 * Math.min(w, h)));
  let sum = 0;
  let sum2 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const c: RGB = [data[i]!, data[i + 1]!, data[i + 2]!];
      const l = lum(c);
      sum += l;
      sum2 += l * l;
      if (x < band || y < band || x >= w - band || y >= h - band) border.push(px.length);
      px.push(c);
    }
  }
  const n = px.length;
  const brightness = sum / n;
  const contrast = Math.sqrt(Math.max(0, sum2 / n - brightness ** 2));
  const { centres, labels } = kmeans(px, 7);
  const share = centres.map(() => 0);
  for (const l of labels) share[l]!++;
  for (let i = 0; i < share.length; i++) share[i]! /= n;
  const borderCount = centres.map(() => 0);
  for (const i of border) borderCount[labels[i]!]!++;
  const ids = centres.map((_, i) => i);
  const housing = ids.reduce((a, b) => (borderCount[b]! > borderCount[a]! ? b : a));
  const others = ids.filter((i) => i !== housing).sort((a, b) => share[b]! - share[a]!);
  const face = others[0] !== undefined && share[others[0]]! >= 0.08 ? others[0] : housing;
  const C = (i: number) => centres[i]!;
  const used = new Set([housing, face]);
  const pick = (ok: (i: number) => boolean, score: (i: number) => number) => {
    const c = ids.filter((i) => !used.has(i) && ok(i)).sort((a, b) => score(b) - score(a))[0];
    if (c !== undefined) used.add(c);
    return c;
  };
  const lf = lum(C(face));
  // numerals / ticks: the most contrasting colour that covers at least a little of the picture, white-ish preferred
  const light = pick((i) => share[i]! >= 0.005, (i) => Math.abs(lum(C(i)) - lf) - 0.25 * sat(C(i)));
  // needle: the most vivid colour, even if small
  const needle = pick((i) => share[i]! >= 0.001 && sat(C(i)) >= 0.35 && Math.max(...C(i)) > 90, (i) => sat(C(i)) * Math.max(...C(i)));
  const red = pick((i) => share[i]! >= 0.001 && sat(C(i)) >= 0.4 && (hue(C(i)) < 25 || hue(C(i)) > 335), (i) => sat(C(i)));
  const ring = pick((i) => share[i]! >= 0.01 && sat(C(i)) < 0.3 && lum(C(i)) > 0.3, (i) => share[i]!);
  const faceHex = hex(C(face));
  const lightHex = light !== undefined ? hex(C(light)) : lf < 0.5 ? "#f2f2f2" : "#111111";
  const needleHex = needle !== undefined ? hex(C(needle)) : "#ff3b1f";
  const isRed = (c: RGB) => sat(c) >= 0.4 && (hue(c) < 25 || hue(c) > 335);
  const colors: CustomColors = {
    housing: hex(C(housing)),
    face: faceHex,
    ring: ring !== undefined ? hex(C(ring)) : mix(lightHex, faceHex, 0.5),
    light: lightHex,
    dim: mix(lightHex, faceHex, 0.4),
    needle: needleHex,
    redline: red !== undefined ? hex(C(red)) : needle !== undefined && isRed(C(needle)) ? needleHex : "#e0231c",
  };
  // drawing style guesses: a bright ring cluster → metal bezel; backlit print on a dark face glows
  const ringStyle: DialTheme["ring"] = ring === undefined ? "tunnel" : lum(C(ring)) > 0.6 && share[ring]! > 0.06 ? "chrome" : "alu";
  const glow = lf < 0.12 ? (light !== undefined && sat(C(light)) > 0.25 ? 6 : 4) : lf > 0.5 ? 0 : 2;
  return {
    colors,
    palette: ids.sort((a, b) => share[b]! - share[a]!).map((i) => ({ hex: hex(C(i)), share: share[i]! })),
    brightness,
    contrast,
    dials: countDials(p),
    dial: { ...DEFAULT_DIAL_THEME, ring: ringStyle, glow, numeralWeight: light !== undefined && share[light]! > 0.08 ? 600 : 500 },
  };
}
