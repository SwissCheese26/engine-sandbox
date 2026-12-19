// Global settings (issue #24): unit preset for the whole game. Stored per browser in localStorage
// (`pruefzelle.settings`), validated on load. No DOM here, so the module runs in unit tests.
import { DEFAULT_FIELDS, isCockpitChoice, validateFields, type CockpitChoice, type CockpitDesignId, type FieldSet } from "./layouts/designs.ts";
import { clampSpeedoKmh, isSpeedoScale, type SpeedoScale } from "./layouts/logic.ts";
import { validateGauges, type GaugeId, type GaugeStyle } from "./layouts/designs.ts";

/** Quantities the player can choose a unit for. The physics stays SI; this is display only. */
export type Quantity = "power" | "torque" | "pressure" | "temp" | "fuel" | "speed" | "distance" | "length" | "volume";

export const QUANTITIES: readonly { q: Quantity; label: string; units: readonly string[] }[] = [
  { q: "power", label: "Leistung", units: ["kW", "PS", "hp"] },
  { q: "torque", label: "Drehmoment", units: ["Nm", "lb·ft", "kpm"] },
  { q: "pressure", label: "Druck", units: ["bar", "psi", "kPa"] },
  { q: "temp", label: "Temperatur", units: ["°C", "°F"] },
  { q: "fuel", label: "Verbrauch", units: ["l/100 km", "km/l", "mpg"] },
  { q: "speed", label: "Geschwindigkeit", units: ["km/h", "mph"] },
  { q: "distance", label: "Strecke", units: ["km", "mi"] },
  { q: "length", label: "Bohrung und Hub", units: ["mm", "in"] },
  { q: "volume", label: "Hubraum", units: ["cm³", "l", "cui"] },
];

export type UnitPrefs = Record<Quantity, string>;
export type PresetId = "metric-kw" | "metric-ps" | "imperial" | "custom";

const METRIC: UnitPrefs = {
  power: "kW", torque: "Nm", pressure: "bar", temp: "°C", fuel: "l/100 km", speed: "km/h", distance: "km", length: "mm", volume: "cm³",
};

export const PRESETS: Record<Exclude<PresetId, "custom">, { label: string; hint: string; units: UnitPrefs }> = {
  "metric-kw": { label: "Metrisch (kW)", hint: "kW, Nm, bar, °C, l/100 km, km/h", units: METRIC },
  "metric-ps": { label: "Metrisch (PS)", hint: "PS, Nm, bar, °C, l/100 km, km/h", units: { ...METRIC, power: "PS" } },
  imperial: {
    label: "Imperial",
    hint: "hp, lb·ft, psi, °F, mpg, mph",
    units: { power: "hp", torque: "lb·ft", pressure: "psi", temp: "°F", fuel: "mpg", speed: "mph", distance: "mi", length: "in", volume: "cui" },
  },
};

/** Sandbox views (#26). Only the display changes; the simulation and its data are shared. Since #94 there are two:
 *  the Prüfzelle and the Cockpit, whose look is chosen with `cockpitDesign`. */
export type LayoutId = "pruefzelle" | "cockpit";

export const LAYOUTS: readonly { id: LayoutId; label: string; hint: string }[] = [
  { id: "pruefzelle", label: "Prüfzelle", hint: "Schnittbild, Instrumententafel und Linienschreiber" },
  { id: "cockpit", label: "Cockpit", hint: "Kombiinstrument mit Kontrollleuchten, in mehreren Designs" },
];

export function isLayoutId(v: unknown): v is LayoutId {
  return typeof v === "string" && LAYOUTS.some((l) => l.id === v);
}

/** Views before #94 that are cockpit designs now: stored layout → design shown in the cockpit. */
export const LEGACY_LAYOUT_DESIGN: Readonly<Record<string, CockpitDesignId>> = { race: "race", compact: "hud" };

export interface Settings {
  preset: PresetId;
  /** Units of the custom preset (kept while another preset is active, so switching back restores them). */
  custom: UnitPrefs;
  /** View of the sandbox (#26). */
  layout: LayoutId;
  /** Full scale of the cockpit speedometer, and the value of the "Eigene" scale in km/h. */
  speedo: SpeedoScale;
  speedoCustomKmh: number;
  /** Look of the cockpit (#83): colours, dials and arrangement; the values stay the same. */
  cockpitDesign: CockpitChoice;
  /** What the three switchable fields of the digital cockpit show (#83). */
  ckFields: FieldSet;
  /** Additional gauges of the cockpit console strip (#83), round or as bars, and the tuning bar. */
  ckGauges: GaugeId[];
  ckGaugeStyle: GaugeStyle;
  ckTuneBar: boolean;
  /** Gas lever on the chassis dyno: "spring" = back to 0 when let go (pedal), "hold" = stays (hand throttle). */
  throttle: "spring" | "hold";
  /** Shift buttons (▲ gear ▼) in the bottom control bar: "auto" = on touch screens, "on" = always, "off" = never. */
  shiftPad: "auto" | "on" | "off";
  /** Gas key response (#66): seconds from 0 to 100 % (0 = instant full throttle). Also in the Bedienpult. */
  gasRamp: GasRamp;
  /** Start with a warm engine (#66). Also in the Bedienpult. */
  startWarm: boolean;
  /** Measure a full-load curve automatically after each engine change (#66). Also on the recorder. */
  autoMeasure: boolean;
  /** Side of the gas lever on touch screens (#66): "right" = brake left, gas right; "left" = mirrored. */
  pedalSide: "right" | "left";
  /** Keep the screen on while the engine runs (Screen Wake Lock API, #44/#66). */
  wakeLock: boolean;
  /** Vibration on limiter, ABS and engine damage (#44): "auto" = on touch screens, "on", "off". */
  vibration: "auto" | "on" | "off";
  /** Realism level (#66) → SimInputs.damage: "real", "lenient" (warnings only), "off" (sandbox, no damage). */
  realism: "real" | "lenient" | "off";
  /** Fuel prices in €/l for the cost in the board computer (#66). */
  fuelPrice: { diesel: number; petrol: number };
  /** Hinweise zu Grenzwerten: "off" = none (default, the control bar stays calm), "toast" = short toast at the top.
   *  Critical events (engine destroyed, tank empty) are shown as a toast in any case. */
  limitHints: "off" | "toast";
  /** Engine sound on (default). Browsers need a user gesture: it starts on the first tap or key in the sandbox. */
  sound: boolean;
  /** Sound volume 0 … 1. */
  volume: number;
  /** Auto-Hold (issue #91): the parking brake holds the car at standstill by itself. Default on. */
  autoHold: boolean;
  /** "Kurz erklärt" (#93): the cheat sheet as the last step of the Sandbox start. "Nicht mehr anzeigen" sets false. */
  sandboxIntro: boolean;
  /** "Effekte (Rauch/Dampf)": faint tyre smoke and engine steam over the instruments (default on). */
  effects: boolean;
  /** Tesla-Spielchen (#108): "Furz-Modus" Easter egg (key F / button in the drive modes), default off. */
  fartMode: boolean;
  /** Hidden Easter egg (#108): rainbow speed band on the E-Tacho; unlocked by 5 taps on the E-Tuner's title. */
  rainbowRoad: boolean;
}

export type GasRamp = 0 | 1 | 3;
export const GAS_RAMPS: readonly { s: GasRamp; label: string }[] = [
  { s: 0, label: "Sofort Vollgas" },
  { s: 1, label: "Zügig (1 s)" },
  { s: 3, label: "Gefühlvoll (3 s)" },
];
export const REALISM: readonly { id: Settings["realism"]; label: string; hint: string }[] = [
  { id: "real", label: "Realistisch", hint: "Schäden, Überdrehen und Hitzetod: der Motor kann kaputtgehen." },
  { id: "lenient", label: "Nachsichtig", hint: "Warnungen und Verschleiß, aber der Motor geht nie kaputt." },
  { id: "off", label: "Sandbox", hint: "Keine Schäden und kein Verschleiß. Warnungen bleiben sichtbar." },
];
/** Allowed fuel price range, €/l. */
export const FUEL_PRICE_MIN = 0.1;
export const FUEL_PRICE_MAX = 10;

export const DEFAULT_SETTINGS: Settings = {
  preset: "metric-kw", custom: { ...METRIC }, layout: "pruefzelle", speedo: "standard", speedoCustomKmh: 240, cockpitDesign: "classic", ckFields: [...DEFAULT_FIELDS], ckGauges: [], ckGaugeStyle: "round", ckTuneBar: false, throttle: "spring", shiftPad: "auto",
  gasRamp: 0, startWarm: false, autoMeasure: true, pedalSide: "right", wakeLock: true, vibration: "auto", realism: "real",
  fuelPrice: { diesel: 1.65, petrol: 1.75 }, limitHints: "off", sound: true, volume: 0.6, autoHold: true, sandboxIntro: true, effects: true,
  fartMode: false, rainbowRoad: false,
};

/** A stored volume, clamped to 0 … 1 in 5 % steps; anything else gives the default. */
export function clampVolume(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return DEFAULT_SETTINGS.volume;
  return Math.round(Math.min(1, Math.max(0, v)) * 20) / 20;
}

/** A stored price, rounded to cents and clamped; anything else gives the fallback. */
export function clampFuelPrice(v: unknown, fallback: number): number {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return fallback;
  return Math.round(Math.min(FUEL_PRICE_MAX, Math.max(FUEL_PRICE_MIN, n)) * 100) / 100;
}

function oneOf<T extends string | number>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

export const SETTINGS_KEY = "pruefzelle.settings";

/** Accepts anything (stored JSON may be old, edited or broken) and returns valid settings. */
export function validateSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const preset: PresetId = r.preset === "custom" || (typeof r.preset === "string" && r.preset in PRESETS) ? (r.preset as PresetId) : DEFAULT_SETTINGS.preset;
  const c = (r.custom && typeof r.custom === "object" ? r.custom : {}) as Record<string, unknown>;
  const custom = { ...METRIC };
  for (const { q, units } of QUANTITIES) {
    const v = c[q];
    if (typeof v === "string" && units.includes(v)) custom[q] = v;
  }
  // #94: the old views "race" and "compact" open the cockpit with the matching design
  const legacy = typeof r.layout === "string" && Object.hasOwn(LEGACY_LAYOUT_DESIGN, r.layout) ? LEGACY_LAYOUT_DESIGN[r.layout] : undefined;
  const layout = legacy ? "cockpit" : isLayoutId(r.layout) ? r.layout : DEFAULT_SETTINGS.layout;
  const speedo = isSpeedoScale(r.speedo) ? r.speedo : DEFAULT_SETTINGS.speedo;
  const throttle = r.throttle === "hold" ? "hold" : "spring";
  const shiftPad = r.shiftPad === "on" || r.shiftPad === "off" ? r.shiftPad : "auto";
  const d = DEFAULT_SETTINGS;
  const fp = (r.fuelPrice && typeof r.fuelPrice === "object" ? r.fuelPrice : {}) as Record<string, unknown>;
  return {
    preset, custom, layout, speedo, speedoCustomKmh: clampSpeedoKmh(r.speedoCustomKmh), throttle, shiftPad,
    cockpitDesign: legacy ?? (isCockpitChoice(r.cockpitDesign) ? r.cockpitDesign : d.cockpitDesign),
    ckFields: validateFields(r.ckFields),
    ckGauges: validateGauges(r.ckGauges),
    ckGaugeStyle: oneOf(r.ckGaugeStyle, ["round", "bar"] as const, d.ckGaugeStyle),
    ckTuneBar: typeof r.ckTuneBar === "boolean" ? r.ckTuneBar : d.ckTuneBar,
    gasRamp: oneOf(r.gasRamp, GAS_RAMPS.map((g) => g.s), d.gasRamp),
    startWarm: typeof r.startWarm === "boolean" ? r.startWarm : d.startWarm,
    autoMeasure: typeof r.autoMeasure === "boolean" ? r.autoMeasure : d.autoMeasure,
    pedalSide: oneOf(r.pedalSide, ["right", "left"] as const, d.pedalSide),
    wakeLock: typeof r.wakeLock === "boolean" ? r.wakeLock : d.wakeLock,
    vibration: oneOf(r.vibration, ["auto", "on", "off"] as const, d.vibration),
    realism: oneOf(r.realism, ["real", "lenient", "off"] as const, d.realism),
    fuelPrice: { diesel: clampFuelPrice(fp.diesel, d.fuelPrice.diesel), petrol: clampFuelPrice(fp.petrol, d.fuelPrice.petrol) },
    limitHints: oneOf(r.limitHints, ["off", "toast"] as const, d.limitHints),
    sound: typeof r.sound === "boolean" ? r.sound : d.sound,
    volume: clampVolume(r.volume),
    autoHold: typeof r.autoHold === "boolean" ? r.autoHold : d.autoHold,
    sandboxIntro: typeof r.sandboxIntro === "boolean" ? r.sandboxIntro : d.sandboxIntro,
    effects: typeof r.effects === "boolean" ? r.effects : d.effects,
    fartMode: typeof r.fartMode === "boolean" ? r.fartMode : d.fartMode,
    rainbowRoad: typeof r.rainbowRoad === "boolean" ? r.rainbowRoad : d.rainbowRoad,
  };
}

/** Keys of the Bedienpult/recorder before #66; their values move into the settings once. */
export const LEGACY_KEYS = { gasRamp: "pruefzelle.gasRamp", startWarm: "pruefzelle.startWarm", autoMeasure: "pruefzelle.autoMeasure" } as const;

/** Merges the pre-#66 single keys into raw settings (only where the settings lack the field). Pure for tests. */
export function migrateLegacy(raw: Record<string, unknown>, get: (key: string) => string | null): Record<string, unknown> {
  const out = { ...raw };
  const ramp = get(LEGACY_KEYS.gasRamp);
  if (!("gasRamp" in out) && ramp !== null) out.gasRamp = Number(ramp);
  const warm = get(LEGACY_KEYS.startWarm);
  if (!("startWarm" in out) && warm !== null) out.startWarm = warm === "1";
  const auto = get(LEGACY_KEYS.autoMeasure);
  if (!("autoMeasure" in out) && auto !== null) out.autoMeasure = auto !== "0";
  return out;
}

/** The units in effect for these settings. */
export function unitsOf(s: Settings): UnitPrefs {
  return s.preset === "custom" ? { ...s.custom } : { ...PRESETS[s.preset].units };
}

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Per-instrument unit choices (#21), owned by units.ts; named here for the one-time migration. */
export const UNIT_OVERRIDES_KEY = "pruefzelle.units";

/** Stores migrated settings and drops the legacy keys; a failing write keeps the migrated values for this visit. */
function persistMigration(st: Storage, s: Settings) {
  try {
    st.setItem(SETTINGS_KEY, JSON.stringify(s));
    for (const k of Object.values(LEGACY_KEYS)) st.removeItem(k);
  } catch {
    /* storage full or blocked: the legacy keys stay and are migrated again next time */
  }
}

export function loadSettings(): Settings {
  const st = storage();
  try {
    const raw = st?.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      const obj = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
      if (!st || !Object.values(LEGACY_KEYS).some((k) => st.getItem(k) !== null)) return validateSettings(obj);
      // one source of truth (#66): the old single keys go into the settings and are removed
      const s = validateSettings(migrateLegacy(obj, (k) => st.getItem(k)));
      persistMigration(st, s);
      return s;
    }
    // first visit with settings (#24): unit clicks from before #21 were chosen without a global default
    // and would hide the new setting, so they are dropped once; storing the settings marks it as done
    const s = validateSettings(st ? migrateLegacy({}, (k) => st.getItem(k)) : null);
    if (st) {
      try {
        st.removeItem(UNIT_OVERRIDES_KEY);
      } catch {
        /* keep going: the settings below matter more */
      }
      persistMigration(st, s);
    }
    return s;
  } catch {
    return validateSettings(null);
  }
}

let current: Settings | null = null;
let currentUnits: UnitPrefs | null = null;
const listeners = new Set<(s: Settings) => void>();

export function getSettings(): Settings {
  return (current ??= loadSettings());
}

/** Units in effect right now (the global choice; a single instrument may still override it). */
export function prefs(): UnitPrefs {
  // cached: read every frame by the live readouts
  return (currentUnits ??= unitsOf(getSettings()));
}

/** Stores the settings (best effort) and tells every listener. */
export function setSettings(s: Partial<Settings>) {
  current = validateSettings({ ...getSettings(), ...s });
  currentUnits = null;
  try {
    storage()?.setItem(SETTINGS_KEY, JSON.stringify(current));
  } catch {
    /* storage unavailable: setting lasts for this visit */
  }
  for (const fn of listeners) fn(current);
}

/** Calls fn after every change; returns the unsubscribe function. */
export function onSettingsChange(fn: (s: Settings) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** "Nur Einstellungen zurücksetzen" (#66): back to the defaults, stored and announced like any change. */
export function resetSettings() {
  setSettings(DEFAULT_SETTINGS);
}

/** sessionStorage flag: "Alles zurücksetzen" wipes once more right after the reload (main.ts). */
export const WIPE_FLAG = "pruefzelle.wipe";

/** Every key this game stores in localStorage (prefix `pruefzelle.`). */
export const STORAGE_PREFIX = "pruefzelle.";

/** "Alles zurücksetzen" (#66): removes every `pruefzelle.*` key (engines, runs, board computer, settings…).
 *  Returns the number of removed keys. The caller reloads the page so no module keeps old state in memory. */
export function clearAllStorage(st: Pick<Storage, "length" | "key" | "removeItem"> | null = storage()): number {
  if (!st) return 0;
  const keys: string[] = [];
  for (let i = 0; i < st.length; i++) {
    const k = st.key(i);
    if (k?.startsWith(STORAGE_PREFIX)) keys.push(k);
  }
  for (const k of keys) st.removeItem(k);
  current = null;
  currentUnits = null;
  return keys.length;
}

/** Tests only: forget the cached settings so the next read loads them again. */
export function resetSettingsCache() {
  current = null;
  currentUnits = null;
}
