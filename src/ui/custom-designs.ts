// Custom cockpit designs from a photo (#158): stored per browser under one validated localStorage key. Only the derived
// design is stored (name, dial count, colours, DialTheme), never the photo (privacy, size). Loading puts them into the
// design registry (designs.ts setCustomDesigns), so the picker, the cockpit and the extra gauges know them.
import { CUSTOM_COLOR_KEYS, DEFAULT_DIAL_THEME, isCustomId, setCustomDesigns, type CustomColors, type CustomDesign, type CustomDesignId, type DialTheme } from "./layouts/designs.ts";

export const CUSTOM_DESIGNS_KEY = "pruefzelle.customDesigns";
export const MAX_CUSTOM_DESIGNS = 12;
const DEFAULT_COLORS: CustomColors = { housing: "#111111", face: "#050505", ring: "#8d9096", light: "#f2f2f2", dim: "#8a8a8a", needle: "#ff3b1f", redline: "#e0231c" };

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
const oneOf = <T extends string>(v: unknown, opts: readonly T[], fb: T): T => (opts.includes(v as T) ? (v as T) : fb);

export function validateDialTheme(raw: unknown): DialTheme {
  const r = (raw ?? {}) as Record<string, unknown>;
  const d = DEFAULT_DIAL_THEME;
  return {
    needle: oneOf(r.needle, ["taper", "tip", "bar"] as const, d.needle),
    ring: oneOf(r.ring, ["alu", "tunnel", "chrome", "none"] as const, d.ring),
    numeralWeight: Math.round(num(r.numeralWeight, 300, 800, d.numeralWeight) / 100) * 100,
    numeralScale: num(r.numeralScale, 0.8, 1.3, d.numeralScale),
    glow: Math.round(num(r.glow, 0, 12, d.glow)),
    minorTicks: typeof r.minorTicks === "boolean" ? r.minorTicks : d.minorTicks,
    ...(r.glass === true ? { glass: true } : {}),
  };
}

/** One stored design, or null when it has no valid id. Everything else falls back field by field. */
export function validateCustomDesign(raw: unknown): CustomDesign | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (!isCustomId(r.id)) return null;
  const c = (r.colors ?? {}) as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 40) : "";
  return {
    id: r.id,
    name: name || "Eigenes Design",
    dials: r.dials === 1 || r.dials === 3 ? r.dials : 2,
    colors: Object.fromEntries(CUSTOM_COLOR_KEYS.map((k) => [k, isHex(c[k]) ? (c[k] as string).toLowerCase() : DEFAULT_COLORS[k]])) as CustomColors,
    dial: validateDialTheme(r.dial),
  };
}

/** The stored list: valid entries only, each id once, at most MAX_CUSTOM_DESIGNS. */
export function validateCustomDesigns(raw: unknown): CustomDesign[] {
  const out: CustomDesign[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const d = validateCustomDesign(r);
    if (d && !out.some((o) => o.id === d.id) && out.length < MAX_CUSTOM_DESIGNS) out.push(d);
  }
  return out;
}

function store(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Reads the stored designs into the registry and returns them. */
export function loadCustomDesigns(): CustomDesign[] {
  let raw: unknown = [];
  try {
    raw = JSON.parse(store()?.getItem(CUSTOM_DESIGNS_KEY) ?? "[]");
  } catch {
    // broken entry: start empty
  }
  const list = validateCustomDesigns(raw);
  setCustomDesigns(list);
  return list;
}

function save(list: CustomDesign[]): CustomDesign[] {
  const v = validateCustomDesigns(list);
  setCustomDesigns(v);
  try {
    store()?.setItem(CUSTOM_DESIGNS_KEY, JSON.stringify(v));
  } catch {
    // blocked or full storage: the designs live until the page is closed
  }
  return v;
}

export function newCustomId(): CustomDesignId {
  return `custom-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

/** Adds or replaces a design (by id). Returns false when the list is full. */
export function putCustomDesign(d: CustomDesign): boolean {
  const list = loadCustomDesigns();
  const i = list.findIndex((o) => o.id === d.id);
  if (i < 0 && list.length >= MAX_CUSTOM_DESIGNS) return false;
  if (i < 0) list.push(d);
  else list[i] = d;
  save(list);
  return true;
}

export function renameCustomDesign(id: string, name: string) {
  save(loadCustomDesigns().map((d) => (d.id === id ? { ...d, name } : d)));
}

export function deleteCustomDesign(id: string) {
  save(loadCustomDesigns().filter((d) => d.id !== id));
}
