// Schaltknöpfe in der Bedienleiste: ▲ up, the gear, ▼ down, next to brake and gas – so on a phone one can shift
// without scrolling to the Getriebe-Pult. Shown by the setting "Schaltknöpfe in der Bedienleiste" (settings.ts):
// auto = touch screens only (CSS media query), on = always, off = never; only on the chassis dyno, not with a CVT.
import type { Drivetrain } from "../core/index.ts";
import { getSettings } from "./settings.ts";

/** Drive selector of an electric car (#108): P = parking brake, R = reverse (#126: motors reversed), N = no drive torque, D = drive. */
export type EvSelector = "P" | "R" | "N" | "D";
const ORDER: readonly EvSelector[] = ["P", "R", "N", "D"];

export class ShiftPad {
  readonly el: HTMLElement;
  private gearOut: HTMLElement;
  private revBtn: HTMLButtonElement;
  private last = "";
  private evEl: HTMLElement;
  private electric = false;
  /** Drive selector position of an electric car; the app passes no pedal outside D. */
  selector: EvSelector = "D";

  constructor(private dt: () => Drivetrain) {
    const el = document.createElement("div");
    el.className = "shiftpad";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", "Schalten");
    el.innerHTML = `
      <button type="button" class="shiftpad__btn" data-shift="1" aria-label="Hochschalten" title="Hochschalten (E)">▲</button>
      <output class="shiftpad__gear num" aria-live="off">N</output>
      <button type="button" class="shiftpad__btn" data-shift="-1" aria-label="Runterschalten" title="Runterschalten (Q)">▼</button>
      <button type="button" class="shiftpad__btn shiftpad__rev" aria-label="Rückwärtsgang" aria-pressed="false" title="Rückwärtsgang, nur im Stand (R)">R</button>
      <div class="shiftpad__ev" role="radiogroup" aria-label="Fahrstufe" hidden>${ORDER
        .map((p) => `<button type="button" class="shiftpad__sel num" role="radio" aria-checked="${p === "D"}" data-sel="${p}" title="Fahrstufe ${p} (Q / E)">${p}</button>`)
        .join("")}</div>`;
    this.el = el;
    this.gearOut = el.querySelector("output")!;
    // R (#126): in and out of reverse at standstill (the drivetrain refuses it while rolling)
    this.revBtn = el.querySelector(".shiftpad__rev")!;
    this.revBtn.addEventListener("click", () => {
      const d = this.dt();
      d.setReverse(!d.state.reverse);
    });
    this.revBtn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") e.stopPropagation(); // not the gas key
    });
    this.evEl = el.querySelector(".shiftpad__ev")!;
    this.evEl.querySelectorAll<HTMLButtonElement>("[data-sel]").forEach((b) => {
      b.addEventListener("click", () => this.select(b.dataset.sel as EvSelector));
      b.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
      });
    });
    el.querySelectorAll<HTMLButtonElement>("[data-shift]").forEach((b) => {
      const dir = Number(b.dataset.shift) as 1 | -1;
      // pointerdown: the shift happens with the finger, not after it lifts (like a paddle)
      b.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        this.dt().shift(dir);
      });
      // keyboard (Enter/Space) and assistive tech (VoiceOver, TalkBack, Voice Control) fire a click without a
      // pointer press (detail 0); a real tap already shifted on pointerdown
      b.addEventListener("click", (e) => {
        if (e.detail === 0) this.dt().shift(dir);
      });
      b.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation(); // not the gas key
      });
      b.addEventListener("contextmenu", (e) => e.preventDefault());
    });
  }

  /** Electric car loaded: P/R/N/D instead of ▲ gear ▼, back to D. */
  setElectric(on: boolean) {
    this.electric = on;
    this.el.classList.toggle("is-ev", on);
    this.el.setAttribute("aria-label", on ? "Fahrstufe" : "Schalten");
    this.evEl.hidden = !on;
    for (const b of this.el.querySelectorAll<HTMLElement>(".shiftpad__btn, .shiftpad__gear")) b.hidden = on;
    this.selector = "D";
    this.syncSel();
    this.last = "";
  }

  /** Q / E (#154 review: the shift keys of the combustion car): one step towards P or D; false for a combustion car. */
  step(dir: 1 | -1): boolean {
    if (!this.electric) return false;
    const at = (i: number) => ORDER[Math.max(0, Math.min(ORDER.length - 1, i))]!;
    const i = ORDER.indexOf(this.selector) + dir;
    // R refused while rolling (#126): the step goes on to the next position
    if (!this.select(at(i))) this.select(at(i + dir));
    return true;
  }

  /**
   * P applies the parking brake; leaving P releases it. R and D set the motor direction – only at standstill
   * (#126): refused while rolling, the selector stays. P and N keep the direction.
   */
  select(p: EvSelector): boolean {
    if (!this.electric) return false;
    const d = this.dt();
    if ((p === "R" || p === "D") && !d.setReverse(p === "R")) return false;
    if (p === "P") d.setParkingBrake(true);
    else if (this.selector === "P") d.setParkingBrake(false);
    this.selector = p;
    this.syncSel();
    return true;
  }

  /** R key (#126): R ↔ D on the selector of an electric car; false for a combustion car. */
  toggleReverse(): boolean {
    if (!this.electric) return false;
    this.select(this.selector === "R" ? "D" : "R");
    return true;
  }

  /** Pedal factor of the drive selector: 1 in D and R (and for combustion cars), else 0. */
  get pedalGate(): number {
    return !this.electric || this.selector === "D" || this.selector === "R" ? 1 : 0;
  }

  private syncSel() {
    this.evEl.querySelectorAll<HTMLButtonElement>("[data-sel]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.sel === this.selector)));
  }

  /** Per frame: visibility (setting, chassis dyno, no CVT) and the gear label. */
  update(onVehicle: boolean) {
    const d = this.dt();
    const s = d.state;
    const mode = getSettings().shiftPad;
    // the same rule for ▲ gear ▼ and P N D (#154: same slot): "auto" = touch screens, "on" = always, "off" = never
    const show = onVehicle && mode !== "off" && (this.electric || s.type !== "cvt");
    // the parking brake released elsewhere (Halten) while in P: the selector follows to N
    if (this.electric && this.selector === "P" && !s.parkingBrake) {
      this.selector = "N";
      this.syncSel();
    }
    const gear = s.shifting && s.type === "manual" ? "–" : d.gearLabel();
    const key = `${show}|${mode}|${gear}|${d.canReverse}`;
    if (key === this.last) return;
    this.last = key;
    this.revBtn.setAttribute("aria-pressed", String(!!s.reverse));
    this.revBtn.disabled = !d.canReverse;
    this.el.hidden = !show;
    this.el.classList.toggle("is-auto", mode === "auto");
    this.gearOut.textContent = gear;
  }
}
