// Elektroantrieb im Rollenprüfstand (#108, review of #115): drive mode, live readouts and charging. The readouts are
// rows of the Getriebe-Pult's readout list (same look as Tempo, Vmax, Tankinhalt); "Laden auf" takes the place of
// "Volltanken". Tuning lives on the Werkbank (ev-bench.ts).
import { DRIVE_MODES, DRIVE_MODE_IDS, HYBRID_MODES, hybridModes } from "../core/index.ts";
import type { EngineState, EvDriveMode, EvState, HybridConfig, HybridMode } from "../core/index.ts";
import { fmt } from "./format.ts";
import { getSettings, prefs } from "./settings.ts";
import { toUnit } from "./units.ts";
import { consumptionLine, driveConsumption, rangeText, socText } from "./layouts/ev-logic.ts";

const LIVE_LIMIT: Record<string, string> = {
  none: "–", torque: "Motormoment", power: "Motorleistung", battery: "Akku", thermal: "Temperatur", traction: "Haftung", speed: "Motordrehzahl",
};

export class EvStatus {
  /** Drive mode selector (Getriebe-Pult, in place of the shift buttons). */
  readonly modeEl: HTMLElement;
  /** Readout rows for the Getriebe-Pult's list. */
  readonly rows: HTMLElement[];
  private out: Record<string, HTMLElement> = {};
  private last: Record<string, string> = {};
  private chargeBtns: HTMLButtonElement[] = [];
  private shown = false;
  mode: EvDriveMode | HybridMode = "sport";
  /** Set by the app: drive mode (EV) or operating mode (hybrid, #157) changed. */
  onMode: (m: EvDriveMode | HybridMode) => void = () => {};
  private chargeRow!: HTMLElement;
  private hyRows: HTMLElement[] = [];
  private hybrid: Readonly<HybridConfig> | null = null;
  /** Set by the app: charge the battery to this state of charge. */
  onCharge: (soc: number) => void = () => {};
  /** Set by the app: open the charging session (#108). */
  onChargeOpen: () => void = () => {};
  /** "Akku vorheizen" (#145): button, its state and the pack temperature when it started. */
  private preBtn!: HTMLButtonElement;
  precondition = false;
  private preFromC = Number.NaN;
  private ffBtn!: HTMLButtonElement;
  /** Minutes the last "Vorspulen" skipped (shown on the ready button until preconditioning is switched off). */
  skippedMin = 0;
  /** Set by the app: preconditioning switched on or off; "Vorspulen" pressed. */
  onPrecondition: (on: boolean) => void = () => {};
  onFastForward: () => void = () => {};
  /** Tesla-Spielchen (#108): "Pupsen" pressed (Furz-Modus on); a hard launch (Plaid streaks, see plaidFx). */
  onFart: () => void = () => {};
  onHardLaunch: (g: number) => void = () => {};
  private fartBtn!: HTMLButtonElement;
  private cheetah!: HTMLElement;
  private lastV = 0;
  private lastT = 0;
  private launchT = -1e9;

  constructor() {
    const m = document.createElement("div");
    m.className = "evmode";
    m.hidden = true;
    m.innerHTML = `<span class="evmode__label" id="evmode-l">Fahrmodus</span>
      <div class="evmode__opts" role="radiogroup" aria-labelledby="evmode-l"></div>
      <div class="evmode__opts"><button type="button" class="btn btn--small evmode__pre" data-control="ev-precondition" aria-pressed="false" title="Heizt den Akku mit Strom aus dem Akku auf seine Bestleistungstemperatur. Dauert je nach Außentemperatur 20 … 45 Minuten.">Akku vorheizen</button>
        <button type="button" class="btn btn--small" data-control="ev-fast-forward" hidden title="Springt ans Ende des Vorheizens: Akku warm, Ladung um die verbrauchte Energie gesunken.">Vorspulen</button>
        <button type="button" class="btn btn--small" data-control="ev-fart" hidden title="Furz-Modus (Einstellungen): Taste F">Pupsen</button></div>
      <p class="evmode__cheetah" data-o="cheetah" hidden role="status"><b>Cheetah-Stance</b>: Front abgesenkt für den Start. Nur Anzeige, das Fahrwerk im Modell bleibt gleich.</p>`;
    this.modeEl = m;
    this.preBtn = m.querySelector<HTMLButtonElement>(".evmode__pre")!;
    this.ffBtn = m.querySelector<HTMLButtonElement>("[data-control=ev-fast-forward]")!;
    this.ffBtn.addEventListener("click", () => this.onFastForward());
    this.fartBtn = m.querySelector<HTMLButtonElement>("[data-control=ev-fart]")!;
    this.fartBtn.addEventListener("click", () => this.onFart());
    this.cheetah = m.querySelector<HTMLElement>("[data-o=cheetah]")!;
    this.preBtn.addEventListener("click", () => {
      this.precondition = !this.precondition;
      this.preFromC = Number.NaN;
      this.skippedMin = 0;
      this.onPrecondition(this.precondition);
    });
    this.renderModes(DRIVE_MODE_IDS.map((id) => [id, DRIVE_MODES[id]]));
    const row = (label: string, key: string, extra = "") => {
      const d = document.createElement("div");
      d.className = "gearbox__ev";
      d.hidden = true;
      d.innerHTML = `<dt>${label}</dt><dd class="num"><span data-o="${key}">–</span>${extra}</dd>`;
      return d;
    };
    const charge = document.createElement("div");
    charge.className = "gearbox__ev gearbox__charge";
    charge.hidden = true;
    // #108: a charging session with the real curve (charge-panel.ts); "10 %" stays as a quick test button
    charge.innerHTML = `<dt>Laden</dt><dd><button type="button" class="btn btn--small" data-control="charge-open" aria-haspopup="dialog" title="Ladesäule wählen, Ladekurve live, Zeit und Kosten">An die Säule …</button><button type="button" class="btn btn--small" data-control="charge-10" data-soc="0.1" title="Zum Testen: Akku fast leer">10 %</button></dd>`;
    this.chargeBtns = [...charge.querySelectorAll<HTMLButtonElement>("button")];
    this.chargeRow = charge;
    charge.querySelector("[data-control=charge-10]")!.addEventListener("click", () => this.onCharge(0.1));
    charge.querySelector("[data-control=charge-open]")!.addEventListener("click", () => this.onChargeOpen());
    this.rows = [
      row("Ladezustand", "soc"),
      charge,
      row("Reichweite", "range"),
      row("Akkuleistung", "power"),
      row("Rekuperiert", "regen"),
      row("Ø Verbrauch", "cons"),
      row("Akku", "pack"),
      row("Akkutemperatur", "batt"),
      row("E-Motor", "motor"),
      row("Begrenzt durch", "limit"),
    ];
    // hybrid (#157): engine and fuel next to the battery rows
    this.hyRows = [row("Verbrenner", "engine"), row("Kraftstoff", "fuel"), row("Energiefluss", "flow")];
    this.rows.splice(1, 0, ...this.hyRows);
    for (const r of this.rows) r.querySelectorAll<HTMLElement>("[data-o]").forEach((n) => (this.out[n.dataset.o!] = n));
    this.out.pre = this.preBtn;
    this.setMode("sport", false);
  }

  /** Electric car loaded or not: shows or hides the rows. */
  setShown(on: boolean) {
    this.shown = on;
    this.modeEl.hidden = !on;
    for (const r of this.rows) r.hidden = !on;
    this.syncHybridRows();
  }

  private renderModes(list: [string, { label: string; hint: string }][]) {
    const box = this.modeEl.querySelector(".evmode__opts")!;
    box.innerHTML = list.map(([id, d]) => `<button type="button" class="btn btn--small" role="radio" aria-checked="false" data-mode="${id}" title="${d.hint}">${d.label}</button>`).join("");
    box.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => b.addEventListener("click", () => this.setMode(b.dataset.mode as EvDriveMode | HybridMode, true)));
  }

  /** Hybrid loaded (#157) or not: operating modes instead of the EV drive modes, engine rows, charging only for plug-ins. */
  setHybrid(hy: Readonly<HybridConfig> | null) {
    if (hy === this.hybrid) return;
    this.hybrid = hy;
    this.modeEl.querySelector(".evmode__label")!.textContent = hy ? "Betriebsart" : "Fahrmodus";
    this.renderModes(hy ? hybridModes(hy).map((id) => [id, HYBRID_MODES[id]]) : DRIVE_MODE_IDS.map((id) => [id, DRIVE_MODES[id]]));
    this.syncHybridRows();
  }

  private syncHybridRows() {
    for (const r of this.hyRows) r.hidden = !this.shown || !this.hybrid;
    this.chargeRow.hidden = !this.shown || (!!this.hybrid && !this.hybrid.plugIn);
    this.preBtn.hidden = this.chargeRow.hidden;
  }

  setMode(m: EvDriveMode | HybridMode, notify: boolean) {
    this.mode = m;
    this.modeEl.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === m)));
    if (notify) this.onMode(m);
  }

  private put(k: string, v: string) {
    if (this.last[k] === v) return;
    this.last[k] = v;
    this.out[k]!.textContent = v;
  }

  /** `tripL100`: trip average fuel of a hybrid, l/100 km (the trip computer, NaN while too short). */
  update(s: EngineState, speedKmh: number, tripL100 = Number.NaN) {
    const ev = s.ev;
    if (!ev || !this.shown) return;
    const u = prefs();
    const pw = (kw: number) => `${fmt(toUnit("power", kw, u.power))} ${u.power}`;
    this.put("soc", socText(ev.soc));
    this.put("range", rangeText(ev.rangeKm, u));
    this.put("power", ev.powerKw < -0.5 ? `−${pw(-ev.powerKw)}` : pw(Math.max(0, ev.powerKw)));
    this.put("regen", `${fmt(ev.regenKwh, 2)} kWh`);
    const hyCons = this.hybrid ? { tripL100, plugIn: !!this.hybrid.plugIn } : null;
    this.put("cons", consumptionLine(driveConsumption(ev, hyCons, u)));
    this.put("pack", `${fmt(ev.packV)} V · ${fmt(ev.packA)} A`);
    this.put("batt", `${fmt(toUnit("temp", ev.batteryC, u.temp))} ${u.temp}`);
    this.put("motor", `${fmt(toUnit("temp", ev.motorC, u.temp))} ${u.temp}`);
    this.put("limit", LIVE_LIMIT[ev.limitedBy] ?? "–");
    const hy = s.hybrid;
    if (hy && this.hybrid) {
      this.put("engine", hy.engineOn ? `${fmt(hy.engineRpm)} 1/min · ${pw(hy.engineKw)}` : hy.engineStarting ? "startet …" : "aus");
      this.put("fuel", `${fmt(hy.fuelLh, 1)} l/h`);
      this.put("flow", flowText(hy));
    }
    if (ev.precondC === undefined) this.preFromC = Number.NaN;
    else if (Number.isNaN(this.preFromC)) this.preFromC = ev.batteryC;
    this.preBtn.setAttribute("aria-pressed", String(ev.precondC !== undefined));
    this.preBtn.classList.toggle("is-ready", !!ev.precondReady);
    this.preBtn.disabled = ev.driveMode === "drag";
    this.ffBtn.hidden = this.preBtn.hidden || ev.precondC === undefined || !!ev.precondReady;
    this.put("pre", precondText(ev, this.preFromC, u.temp) + (ev.precondReady && this.skippedMin > 0 ? ` · ${this.skippedMin} min vorgespult` : ""));
    const moving = speedKmh > 0.5;
    for (const b of this.chargeBtns) b.disabled = moving;
    const st = getSettings();
    this.fartBtn.hidden = !st.fartMode;
    // Cheetah stance (#108): drag mode, standing, ready – a visual note only
    this.cheetah.hidden = !(ev.driveMode === "drag" && ev.ready && speedKmh < 1);
    // hard launch: > 0.6 g below 150 km/h (acceleration from the speed change between frames)
    const now = performance.now();
    const dt = (now - this.lastT) / 1000;
    if (dt > 0.03 && dt < 0.5) {
      const a = ((speedKmh - this.lastV) / 3.6) / dt;
      // only really hard launches (review #197): above 0.8 g; strength grows to 1.4 g
      if (a > 0.8 * G && speedKmh < 150 && now - this.launchT > 1500) {
        this.launchT = now;
        this.onHardLaunch(a / G);
      }
    }
    if (dt > 0.03 || dt < 0) {
      this.lastT = now;
      this.lastV = speedKmh;
    }
  }
}

/** Label of the "Akku vorheizen" button (#145): off, "Vorheizen 23 → 52 °C · 40 %", or ready. */
export function precondText(ev: Pick<EvState, "batteryC" | "precondC" | "precondReady">, fromC: number, unit: string): string {
  if (ev.precondC === undefined) return "Akku vorheizen";
  const T = (c: number) => `${fmt(toUnit("temp", c, unit))}`;
  if (ev.precondReady) return `Akku bereit · ${T(ev.batteryC)} ${unit}`;
  const from = Number.isFinite(fromC) ? fromC : ev.batteryC;
  const pct = clamp01((ev.batteryC - from) / Math.max(0.1, ev.precondC - from));
  return `Vorheizen ${T(from)} → ${T(ev.precondC)} ${unit} · ${Math.round(pct * 100)} %`;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** One line for the power flow (#157): engine → wheels / battery, battery ↔ motor. */
export function flowText(hy: NonNullable<EngineState["hybrid"]>): string {
  const parts: string[] = [];
  if (hy.engineOn && hy.engineToWheelKw > 0.5) parts.push("Motor → Räder");
  if (hy.engineOn && hy.batteryKw < -0.5 && hy.wheelKw >= -0.5) parts.push("Motor → Akku");
  if (hy.batteryKw > 0.5) parts.push("Akku → E-Motor");
  if (hy.batteryKw < -0.5 && hy.wheelKw < -0.5) parts.push("Räder → Akku");
  return parts.length ? parts.join(" · ") : "–";
}

const G = 9.81;

/** Streak strength 0 … 1 for a launch of `g` (0.8 g → 0, 1.4 g and more → 1). */
export function plaidStrength(g: number): number {
  return clamp01((g - 0.8) / 0.6);
}

/**
 * Plaid/Ludicrous streaks (#108): a brief speed-streak overlay whose strength and length follow the acceleration; only
 * with "Effekte" on and without reduced motion.
 */
export function plaidFx(g: number): void {
  const k = plaidStrength(g);
  if (k <= 0) return;
  if (!getSettings().effects || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  let el = document.querySelector<HTMLElement>(".plaid-fx");
  if (!el) {
    el = document.createElement("div");
    el.className = "plaid-fx";
    el.setAttribute("aria-hidden", "true");
    document.body.append(el);
  }
  el.classList.remove("is-on");
  el.style.setProperty("--plaid-k", (0.35 + 0.65 * k).toFixed(2));
  el.style.setProperty("--plaid-s", `${(0.45 + 0.45 * k).toFixed(2)}s`);
  void el.offsetWidth;
  el.classList.add("is-on");
}
