// Werkbank, Elektroantrieb (#108, review of #115): the E-Tuner as plates of the Werkbank. It replaces the combustion
// plates while an electric car is loaded and uses the same field rows (label, slider, value, unit, effect line) and
// a summary plate. The tuning is applied at standstill and stored per vehicle by the app (ev-tuning-store.ts).
import { tyreRatedKmh, type TyreSetup } from "../core/index.ts";
import type { LibraryCar } from "../data/vehicle-library.ts";
import { LIMIT_LABEL, PS_PER_KW, VMAX_BY_LABEL, estimateEvAsync, evTopSpeed, evTuningOf, fastestTuning, matchingTyre, tuneEv, withMotorType, type EvTuning, type MotorAxleKey, type TunedEv } from "../data/ev-tuning.ts";
import { EV_FIELDS, EV_GROUPS, formValue, readForm, type EvField } from "./ev-fields.ts";
import { clamp, fmt, parseNumber, snap } from "./format.ts";
import { getSettings, prefs, setSettings } from "./settings.ts";
import { rangeText } from "./layouts/ev-logic.ts";
import { summaryPlate } from "./bench-summary.ts";

const SCREWS = `<span class="screw screw--tl" aria-hidden="true"></span><span class="screw screw--tr" aria-hidden="true"></span><span class="screw screw--bl" aria-hidden="true"></span><span class="screw screw--br" aria-hidden="true"></span>`;
let uid = 0;

export class EvBench {
  readonly el: HTMLElement;
  private values: Partial<Record<keyof EvTuning, string>> = {};
  private rows = new Map<keyof EvTuning, HTMLElement>();
  private out: Record<string, HTMLElement> = {};
  private car: LibraryCar | null = null;
  private preview: TunedEv | null = null;
  /** Rotor speed limit of the tuned car in its top gear, km/h (upper end of the Vmax limiter). */
  private rpmVmax = Infinity;
  private estTimer = 0;
  private estRun: { cancel(): void } | null = null;
  /** Set by the app: apply a tuned configuration (mass, tyre, stored per vehicle); false while the car moves. */
  onTune: (t: TunedEv, massKg: number) => boolean = () => false;
  /** Set by the app (#150): the vehicle's fitted tyre, and fit another one (false while the car moves). */
  getTyre: () => TyreSetup | null = () => null;
  setTyre: (t: TyreSetup) => boolean = () => false;
  private hint!: HTMLElement;
  /** "Maximum" was pressed: fit the matching speed index together with the tuning. */
  private autoTyre = false;
  /** Set by the app: "Auf Werkszustand" (forget the tuning of this vehicle); false while the car moves. */
  onFactory: () => boolean = () => false;

  constructor() {
    const el = document.createElement("div");
    el.className = "bench__plates evb";
    el.hidden = true;
    for (const g of EV_GROUPS) {
      const plate = document.createElement("section");
      plate.className = "plate";
      plate.dataset.group = `ev-${g.id}`;
      plate.setAttribute("aria-labelledby", `plate-ev-${g.id}`);
      plate.innerHTML = `${SCREWS}<h3 class="plate__title" id="plate-ev-${g.id}">${g.title}</h3><p class="plate__effect">${g.effect}</p>`;
      for (const f of EV_FIELDS.filter((x) => x.group === g.id)) plate.append(this.field(f));
      el.append(plate);
    }
    // the same summary plate as the combustion bench (#154): shared rows first, then the E-Tuner's own
    const { el: sum, out } = summaryPlate("ev", [["motor", "Je Motor"], ["continuous", "Dauerleistung"], ["inverter", "Wechselrichter"]]);
    this.out = out;
    el.append(sum);
    // #150: gentle hint when the tuned Vmax exceeds the tyre's speed index, with a one-tap fix
    this.hint = document.createElement("p");
    this.hint.className = "evb__note evb__tyrehint";
    this.hint.hidden = true;
    this.hint.setAttribute("role", "status");
    this.hint.innerHTML = `<span></span> <button type="button" class="btn btn--small">Passenden Index wählen</button>`;
    this.hint.querySelector("button")!.addEventListener("click", () => this.fixTyre());
    sum.querySelector(".evb__note")!.after(this.hint);
    sum.querySelector("[data-control=tune-max]")!.addEventListener("click", () => {
      this.fill(fastestTuning(this.car!.setup));
      this.autoTyre = true;
      this.scheduleApply();
    });
    sum.querySelector("[data-control=tune-reset]")!.addEventListener("click", () => {
      clearTimeout(this.applyTimer);
      this.put("note", this.onFactory() ? "Werkszustand." : "Erst anhalten, dann lässt sich das Auto zurücksetzen.");
    });
    // hidden Easter egg (#108): 5 taps on the summary title within 3 s toggle Rainbow Road (E-Tacho)
    const title = sum.querySelector<HTMLElement>(".plate__title")!;
    title.dataset.egg = "rainbow";
    let taps: number[] = [];
    title.addEventListener("click", () => {
      const now = Date.now();
      taps = [...taps.filter((t) => now - t < 3000), now];
      if (taps.length < 5) return;
      taps = [];
      this.put("note", toggleRainbow() ? "Rainbow Road freigeschaltet: Schau auf den E-Tacho." : "Rainbow Road aus.");
    });
    this.el = el;
  }

  /** The loaded electric car and the tuning it carries now, or null for a combustion car. */
  setCar(car: LibraryCar | null, tuning?: EvTuning) {
    clearTimeout(this.applyTimer);
    this.car = car?.setup.ev ? car : null;
    this.el.hidden = !this.car;
    if (this.car) {
      this.put("note", "");
      this.fill(tuning ?? this.factory());
    }
  }

  /** The tuning shown in the form (validated). */
  read(keep?: MotorAxleKey): EvTuning {
    // the rotor speed limit depends on ratios and motors, not on the limiter: computed first, then the limiter read
    const f = this.factory();
    this.rpmVmax = tuneEv(this.car!.setup.ev!, readForm(this.values, f, Infinity, keep), this.radius()).rpmVmaxKmh;
    return readForm(this.values, f, this.rpmVmax, keep);
  }

  private factory(): EvTuning {
    return evTuningOf(this.car!.setup.ev!, this.car!.setup.tyre.type, this.car!.setup.speedLimitKmh);
  }

  private radius(): number {
    return this.car!.setup.vehicle.wheelRadiusM;
  }

  /** Upper end of a number field (the Vmax limiter ends at the rotor speed limit). */
  private maxOf(f: EvField & { kind: "number" }): number {
    return f.maxIsRpmLimit ? Math.max(f.min, Math.floor(Math.min(f.max, this.rpmVmax) / f.step) * f.step) : f.max;
  }

  private field(f: EvField): HTMLElement {
    const id = `evf${++uid}`;
    const row = document.createElement("div");
    row.className = `field field--${f.kind === "choice" ? "choice-number" : f.kind}`;
    row.dataset.tune = f.key;
    const label = `<span class="field__label" id="${id}-l">${f.label}</span>`;
    const effect = `<p class="field__effect" id="${id}-fx">${f.effect}</p>`;
    if (f.kind === "number") {
      const d = f.decimals;
      row.innerHTML = `<label class="field__label" for="${id}">${f.label}</label>
        <span class="field__value"><input type="text" inputmode="decimal" class="num field__num" data-role="value" aria-label="${f.label} in ${f.unit}" /><span class="field__unit">${f.unit}</span></span>
        <input type="range" id="${id}" data-role="control" min="${f.min}" max="${f.max}" step="${f.step}" aria-describedby="${id}-fx" />
        <span class="field__range num" aria-hidden="true">${fmt(f.min * f.scale, d)} – ${fmt(f.max * f.scale, d)}</span>${effect}`;
      const slider = row.querySelector<HTMLInputElement>("input[type=range]")!;
      const val = row.querySelector<HTMLInputElement>(".field__num")!;
      slider.addEventListener("input", () => this.set(f.key, String(Number(slider.value) * f.scale)));
      const commit = () => {
        const max = this.maxOf(f);
        const raw = parseNumber(val.value, { min: f.min * f.scale, max: max * f.scale });
        if (!Number.isFinite(raw)) return this.sync();
        this.set(f.key, String(snap(clamp(raw / f.scale, f.min, max), f.min, f.step) * f.scale));
      };
      val.addEventListener("change", commit);
      val.addEventListener("keydown", (e) => e.key === "Enter" && commit());
    } else if (f.kind === "choice") {
      row.innerHTML = `${label}<div class="seg" role="radiogroup" aria-labelledby="${id}-l" aria-describedby="${id}-fx">${f.options
        .map((o) => `<label class="seg__opt"><input type="radio" name="${id}" value="${o.value}" data-role="control" /><span class="num">${o.label}</span></label>`)
        .join("")}</div>${effect}`;
      row.querySelectorAll<HTMLInputElement>("input").forEach((i) => i.addEventListener("change", () => i.checked && this.set(f.key, i.value)));
    } else {
      row.innerHTML = `<label class="field__label" for="${id}">${f.label}</label><select id="${id}" data-role="control" aria-describedby="${id}-fx">${f.options
        .map((o) => `<option value="${o.value}">${o.label}</option>`)
        .join("")}</select>${effect}`;
      const sel = row.querySelector("select")!;
      sel.addEventListener("change", () => this.set(f.key, sel.value));
    }
    this.rows.set(f.key, row);
    return row;
  }

  private set(k: keyof EvTuning, v: string) {
    const prevType = this.read().motorType;
    this.values[k] = v;
    this.put("note", "");
    // motor counts: up to 4 per axle (validTuning)
    const read = this.read(k === "frontMotors" || k === "rearMotors" ? k : undefined);
    // another motor type: the reduction follows its rotor speed limit (#141), so Vmax does not collapse
    const t = k === "motorType" && read.motorType !== prevType ? withMotorType({ ...read, motorType: prevType }, read.motorType) : read;
    this.fill(t);
    this.scheduleApply();
  }

  /** Changes take effect right away, like the combustion Werkbank (no "Anwenden"); debounced for sliders. */
  private applyTimer = 0;
  private scheduleApply() {
    clearTimeout(this.applyTimer);
    this.applyTimer = window.setTimeout(() => this.apply(), 250);
  }

  private fill(t: EvTuning) {
    this.rpmVmax = tuneEv(this.car!.setup.ev!, t, this.radius()).rpmVmaxKmh;
    for (const f of EV_FIELDS) this.values[f.key] = formValue(f, t, this.maxOf(EV_FIELDS.find((x) => x.key === "vmaxKmh") as EvField & { kind: "number" }));
    this.sync();
    this.updatePreview();
  }

  private sync() {
    const t = this.car ? readForm(this.values, this.factory(), this.rpmVmax) : null;
    for (const f of EV_FIELDS) {
      const row = this.rows.get(f.key)!;
      const v = this.values[f.key] ?? "";
      // a hybrid's Vmax limiter sits on the Fahrzeug-Platte with the engine's (#174): its rpm limit is the engine's
      row.hidden = (!!t && !!f.visible && !f.visible(t)) || (f.key === "vmaxKmh" && !!this.car?.setup.hybrid);
      if (f.kind === "number") {
        const n = Number(v);
        const slider = row.querySelector<HTMLInputElement>("input[type=range]")!;
        if (f.maxIsRpmLimit) {
          const max = this.maxOf(f);
          slider.max = String(max);
          row.querySelector(".field__range")!.textContent = `${fmt(f.min)} – ${fmt(max)} (aus)`;
        }
        slider.value = String(n / f.scale);
        const val = row.querySelector<HTMLInputElement>(".field__num")!;
        if (document.activeElement !== val) val.value = fmt(n, f.decimals);
      } else if (f.kind === "choice") {
        row.querySelectorAll<HTMLInputElement>("input").forEach((i) => (i.checked = i.value === v));
      } else row.querySelector("select")!.value = v;
    }
  }

  private updatePreview() {
    if (!this.car) return;
    const car = this.car;
    const p = tuneEv(car.setup.ev!, this.read(), this.radius());
    this.preview = p;
    const u = prefs();
    this.put("power", `${fmt(p.systemPs)} PS · ${fmt(p.systemKw)} kW`);
    this.put("torque", `${fmt(p.ev.motors.reduce((a, m) => a + m.peakTorqueNm, 0))} Nm (Motorwelle)`);
    this.put("motor", `${p.ev.motors.length} × ${fmt(p.motorKw)} kW · ${fmt(p.motorNm)} Nm`);
    this.put("continuous", `${fmt(p.continuousKw)} kW · ${fmt(p.heatKw)} kW Wärme je Motor`);
    this.put("inverter", `${fmt(p.inverterA)} A`);
    this.put("mass", `${fmt(car.setup.vehicle.massKg + p.deltaKg)} kg (${p.deltaKg >= 0 ? "+" : "−"}${fmt(Math.abs(p.deltaKg))})`);
    this.put("limit", LIMIT_LABEL[p.limit]);
    const top = evTopSpeed(car.setup, p);
    const hy = car.setup.hybrid;
    // a hybrid's Vmax is the engine's (Motor summary); here its electric top speed (EV mode, #176)
    this.put("vmax", hy ? `elektrisch bis ${fmt(hy.evMaxKmh)} km/h (Betriebsart EV)` : `${fmt(top.kmh)} km/h, begrenzt durch ${VMAX_BY_LABEL[top.by]}`);
    this.showHint(top.kmh);
    this.put("t100", "…");
    this.put("range", "…");
    if (!this.out.note!.textContent) this.put("note", p.notes.join(" "));
    // the drive estimate is a few hundred ms of simulation: once the input settles, in slices between frames
    clearTimeout(this.estTimer);
    this.estRun?.cancel();
    this.estTimer = window.setTimeout(() => {
      if (this.preview !== p || this.car !== car) return;
      this.estRun = estimateEvAsync(car.setup, p, (e) => {
        if (this.preview !== p) return;
        this.put("limit", `${LIMIT_LABEL[p.limit]}${e.tractionLimited ? `, beim Anfahren ${LIMIT_LABEL.traction}` : ""}`);
        this.put("t100", e.t100 === null ? "über 20 s" : `${fmt(e.t100, 1)} s`);
        this.put("range", rangeText(e.rangeKm, u));
      });
    }, 150);
  }

  private apply() {
    if (!this.preview || !this.car) return;
    const p = this.preview;
    if (!this.onTune(p, this.car.setup.vehicle.massKg + p.deltaKg)) this.put("note", "Erst anhalten, dann lässt sich das Auto umbauen.");
    else if (this.autoTyre) this.fixTyre();
    this.autoTyre = false;
  }

  /** The tuned Vmax of the form (the limiter included), km/h. */
  private vmax(): number {
    return evTopSpeed(this.car!.setup, tuneEv(this.car!.setup.ev!, this.read(), this.radius())).kmh;
  }

  /** Fits the tyre index that covers the tuned Vmax (#150). */
  private fixTyre() {
    const tyre = this.getTyre();
    if (!this.car || !tyre) return;
    const fit = matchingTyre(tyre, this.vmax());
    if (fit !== tyre && !this.setTyre(fit)) this.put("note", "Erst anhalten, dann lässt sich der Reifen wechseln.");
    this.showHint(this.vmax());
  }

  private showHint(vmaxKmh: number) {
    const tyre = this.getTyre();
    const over = !!tyre && vmaxKmh > tyreRatedKmh(tyre) + 0.5;
    this.hint.hidden = !over;
    if (over) this.hint.firstElementChild!.textContent = `Reifen nur bis ${fmt(tyreRatedKmh(tyre!))} km/h – passenden Index wählen.`;
  }

  private put(k: string, v: string) {
    const n = this.out[k]!;
    if (n.textContent !== v) n.textContent = v;
  }
}

/** Rainbow Road on/off (5 taps on the E-Tuner title; no typed code, it would fire game keys); returns the new state. */
export function toggleRainbow(): boolean {
  const on = !getSettings().rainbowRoad;
  setSettings({ rainbowRoad: on });
  return on;
}
