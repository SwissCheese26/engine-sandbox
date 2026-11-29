// Bedienpult: ignition key, start/stop push button, dyno mode, pedal lever, sound, reset and (wide screens only)
// the message strip for warnings and damage. The deck keeps a fixed height: status and messages are one clamped
// line each, limit warnings on phones come as toasts (toasts.ts) when the setting asks for them. Keyboard: I ignition, S starter (hold), Space/W gas (hold),
// arrow keys move the pedal lever in 5 % steps.
import type { EngineState, SimInputs } from "../core/index.ts";
import { clamp, fmt } from "./format.ts";
import { isTouch } from "./device.ts";
import { ICON as LAMP_ICON, parkLampLabel } from "./environment-panel.ts";
import { GAS_RAMPS, clampVolume, getSettings, setSettings, type GasRamp, type Settings } from "./settings.ts";

const PEDAL_STEP = 0.05;

/** Keys that move the gas lever (on the lever itself or, for the arrows, anywhere). */
const LEVER_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"]);

export class ControlPanel {
  readonly el: HTMLElement;
  readonly pedalEl: HTMLElement;
  private ignition: HTMLButtonElement;
  private starter: HTMLButtonElement;
  private mode: HTMLSelectElement;
  private target: HTMLInputElement;
  private targetOut: HTMLOutputElement;
  private targetRow: HTMLElement;
  private muteBtn: HTMLButtonElement;
  private volume: HTMLInputElement;
  private messages: HTMLElement;
  private status: HTMLElement;
  private starterState!: HTMLElement;
  private pedalFill: HTMLElement;
  private pedalOut: HTMLElement;

  /** Lever position set by mouse/touch/arrow keys. */
  private lever = 0;
  /** Gas key response: 0 = instant full throttle, otherwise seconds from 0 to 100 % (setting). */
  private gasRampS = 0;
  /** Current key-driven pedal 0 … 1 (ramps towards gasHeld). */
  private gasLevel = 0;
  private gasHeld = false;
  private starterKey = false;
  /** S held (keyboard) or the brake pedal pressed (touch/mouse): brake on the chassis dyno. */
  private brakeKey = false;
  /** Fingers/pointers on the brake pedal, and Enter/Space while it has focus. */
  private brakePointers = new Set<number>();
  private brakeBtnKey = false;
  get brakeHeld(): boolean {
    return this.brakeKey || this.brakeBtnKey || this.brakePointers.size > 0;
  }
  /** Brake pedal next to the gas lever, shown on touch screens (phones have no S key). */
  readonly brakeEl: HTMLButtonElement;
  /** Parking brake / Auto-Hold toggle (issue #91), next to the brake pedal; key P. */
  readonly parkEl: HTMLButtonElement;
  private parkKey = "";
  private parkLabel: HTMLElement;
  /** Gas lever and brake pedal side by side, as placed in the deck. */
  readonly pedalsEl: HTMLElement;
  private starterPointer = false;
  private warmBox!: HTMLInputElement;
  private rampSel!: HTMLSelectElement;
  private lastMsgKey = "";
  private lastStatus = "";

  muted = true;
  volumeLevel = 0.6;
  onIgnition: (on: boolean) => void = () => {};
  onSound: (muted: boolean, volume: number) => void = () => {};
  onModeChange?: (mode: SimInputs["dynoMode"]) => void;
  onReset: () => void = () => {};
  /** P button or key: toggle the parking brake (chassis dyno only, wired by the app). */
  onPark: () => void = () => {};
  /** Warm/cold start toggled; the app resets a standing engine so the new temperatures apply. */
  onWarmChange: (warm: boolean) => void = () => {};

  constructor(private inputs: SimInputs, soundAvailable: boolean) {
    this.el = document.createElement("section");
    this.el.className = "console";
    this.el.setAttribute("aria-label", "Bedienpult");
    this.el.innerHTML = `
      <div class="console__group console__group--main">
        <button type="button" class="ignkey" role="switch" aria-checked="false" data-control="ignition" aria-keyshortcuts="I" aria-label="Zündung">
          <svg class="ignkey__lock" viewBox="0 0 64 64" aria-hidden="true">
            <circle class="ignkey__bezel" cx="32" cy="32" r="30"/>
            <circle class="ignkey__core" cx="32" cy="32" r="19"/>
            <text class="ignkey__mark ignkey__mark--off" x="32" y="11.5" text-anchor="middle">0</text>
            <text class="ignkey__mark ignkey__mark--on" x="46" y="13.5" text-anchor="middle">I</text>
            <g class="ignkey__key">
              <rect class="ignkey__bow" x="25" y="13" width="14" height="38" rx="6"/>
              <rect class="ignkey__grip" x="28.5" y="18" width="7" height="28" rx="3.5"/>
              <circle class="ignkey__hole" cx="32" cy="45" r="2"/>
            </g>
          </svg>
          <span class="ignkey__text">Zündung <kbd>I</kbd></span>
        </button>
        <button type="button" class="starter" data-control="starter" aria-keyshortcuts="A" aria-describedby="starter-state">
          <span class="starter__ring" aria-hidden="true"><span class="starter__cap"><b>START</b><small>STOP</small></span></span>
          <span class="starter__text">Starter <kbd>A</kbd><span class="kbd-hint"> halten</span></span>
          <span class="sr-only" id="starter-state"></span>
        </button>
        <button type="button" class="readybtn" data-control="ready" aria-pressed="false" aria-keyshortcuts="I">
          <span class="readybtn__cap" aria-hidden="true"><b>READY</b></span>
          <span class="readybtn__text">Fahrbereit <kbd>I</kbd></span>
        </button>
        <button type="button" class="btn btn--small console__more" aria-expanded="false">Prüfstand und Ton</button>
      </div>
      <div class="console__group console__group--dyno">
        <label class="console__field">
          <span>Prüfstand</span>
          <select data-control="mode">
            <option value="free">Frei hochdrehen</option>
            <option value="hold-rpm">Drehzahl halten</option>
            <option value="torque">Konstantes Bremsmoment</option>
            <option value="vehicle">Rollenprüfstand mit Getriebe</option>
          </select>
        </label>
        <label class="console__field console__target" hidden>
          <span class="console__target-label">Solldrehzahl</span>
          <input type="range" data-control="target" />
          <output class="num"></output>
        </label>
      </div>
      <div class="console__group console__group--aux">
        <button type="button" class="btn" data-control="mute" aria-pressed="false">Ton einschalten</button>
        <label class="console__field console__vol">
          <span>Lautstärke</span>
          <input type="range" min="0" max="1" step="0.05" data-control="volume" />
        </label>
        <label class="console__field console__gasramp">
          <span><span class="kbd-only">Gas mit <kbd>W</kbd></span><span class="touch-only">Gas-Rampe</span></span>
          <select data-control="gas-ramp">
            ${GAS_RAMPS.map((g) => `<option value="${g.s}">${g.label}</option>`).join("")}
          </select>
        </label>
        <label class="console__field console__warm"><input type="checkbox" data-control="warm" /> <span>Motor warm starten</span></label>
        <button type="button" class="btn" data-control="reset">Motor zurücksetzen</button>
      </div>
      <div class="console__foot">
        <p class="console__status" role="status" aria-live="polite"></p>
        <div class="console__messages" aria-live="polite" aria-label="Meldungen"></div>
      </div>`;
    this.ignition = this.q("ignition");
    this.starter = this.q("starter");
    this.mode = this.q("mode");
    this.target = this.q("target");
    this.targetRow = this.el.querySelector(".console__target")!;
    this.targetOut = this.targetRow.querySelector("output")!;
    this.muteBtn = this.q("mute");
    this.volume = this.q("volume");
    this.messages = this.el.querySelector(".console__messages")!;
    this.status = this.el.querySelector(".console__status")!;
    this.starterState = this.el.querySelector("#starter-state")!;
    // Without Web Audio there is nothing to switch on: hide the sound controls instead of offering a dead button.
    if (!soundAvailable) {
      this.muteBtn.hidden = true;
      this.volume.closest<HTMLElement>(".console__vol")!.hidden = true;
    }
    const st0 = getSettings();
    this.muted = !st0.sound;
    this.volumeLevel = st0.volume;
    this.volume.value = String(this.volumeLevel);
    this.renderMute();

    // pedal lever lives outside the console grid so it can sit in the thumb zone on phones
    this.pedalEl = document.createElement("div");
    this.pedalEl.className = "pedal";
    this.pedalEl.innerHTML = `
      <span class="pedal__label" id="pedal-label">Gas</span>
      <div class="pedal__track" role="slider" tabindex="0" aria-labelledby="pedal-label" aria-orientation="vertical"
        aria-valuemin="0" aria-valuemax="100" aria-keyshortcuts="Space W ArrowUp ArrowDown">
        <span class="pedal__fill"></span><span class="pedal__knob"></span>
      </div>
      <output class="num pedal__value">0 %</output>
      <span class="pedal__hint"><span class="kbd-only">Leertaste oder <kbd>W</kbd> halten</span><span class="touch-only">Hebel hochschieben</span></span>`;
    this.pedalFill = this.pedalEl.querySelector(".pedal__fill")!;
    // brake pedal: held while pressed (pointer or Enter/Space), like the starter button
    this.brakeEl = document.createElement("button");
    this.brakeEl.type = "button";
    this.brakeEl.className = "brakepedal";
    this.brakeEl.setAttribute("aria-pressed", "false");
    this.brakeEl.innerHTML = `<span class="brakepedal__plate" aria-hidden="true"></span><span class="brakepedal__label">Bremse</span>`;
    this.brakeEl.addEventListener("pointerdown", (e) => {
      this.brakeEl.setPointerCapture?.(e.pointerId);
      this.brakePointers.add(e.pointerId);
      this.renderBrake();
      e.preventDefault();
    });
    // the brake is released only when the last finger leaves it
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      this.brakeEl.addEventListener(ev, (e) => {
        this.brakePointers.delete(e.pointerId);
        this.renderBrake();
      });
    }
    const brakeKey = (on: boolean) => {
      this.brakeBtnKey = on;
      this.renderBrake();
    };
    this.brakeEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        if (!e.repeat) brakeKey(true);
        e.preventDefault();
        e.stopPropagation();
      }
    });
    this.brakeEl.addEventListener("keyup", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        brakeKey(false);
        e.stopPropagation();
      }
    });
    // focus moving away (e.g. a finger on the gas lever) ends only the keyboard brake, not a finger on the pedal
    this.brakeEl.addEventListener("blur", () => this.brakeBtnKey && brakeKey(false));
    this.brakeEl.addEventListener("contextmenu", (e) => e.preventDefault());
    // parking brake (issue #91): a toggle as tall as the gas lever, red "(P)" lit while applied. Always in the bar on
    // the chassis dyno (also on desktop, key P); disabled but in place on the engine dyno, so the bar never moves.
    this.parkEl = document.createElement("button");
    this.parkEl.type = "button";
    this.parkEl.className = "parkbtn";
    this.parkEl.dataset.control = "park";
    this.parkEl.setAttribute("aria-pressed", "false");
    this.parkEl.setAttribute("aria-keyshortcuts", "P");
    this.parkEl.innerHTML = `<span class="parkbtn__plate">${LAMP_ICON.park}<span class="parkbtn__label">Halten</span></span>`;
    this.parkEl.addEventListener("click", () => this.onPark());
    this.parkEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") e.stopPropagation(); // not the gas key
    });
    this.parkEl.addEventListener("contextmenu", (e) => e.preventDefault());
    this.parkLabel = this.parkEl.querySelector(".parkbtn__label")!;
    this.renderPark(false, true, false);
    this.pedalsEl = document.createElement("div");
    this.pedalsEl.className = "pedals";
    this.pedalsEl.append(this.parkEl, this.brakeEl, this.pedalEl);
    this.pedalOut = this.pedalEl.querySelector(".pedal__value")!;

    this.wire();
    this.syncTarget();
    this.renderPedal();
  }

  private q<T extends HTMLElement>(name: string): T {
    return this.el.querySelector<T>(`[data-control="${name}"]`)!;
  }

  private wire() {
    this.ignition.addEventListener("click", () => this.setIgnition(!this.inputs.ignition));
    this.q("ready").addEventListener("click", () => this.setIgnition(!this.inputs.ignition));
    this.q("ready").addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") e.stopPropagation();
    });
    // Space/Enter on the key turn it (a click); they must not reach the global gas key
    this.ignition.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") e.stopPropagation();
    });
    const press = (e: Event) => {
      e.preventDefault();
      this.starterPointer = true;
      this.updateStarter();
    };
    const release = () => {
      this.starterPointer = false;
      this.updateStarter();
    };
    this.starter.addEventListener("pointerdown", (e) => {
      this.starter.setPointerCapture?.(e.pointerId);
      press(e);
    });
    this.starter.addEventListener("pointerup", release);
    this.starter.addEventListener("pointercancel", release);
    this.starter.addEventListener("lostpointercapture", release);
    this.starter.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && !e.repeat) press(e);
      if (e.key === " " || e.key === "Enter") e.stopPropagation();
    });
    this.starter.addEventListener("keyup", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.stopPropagation();
        release();
      }
    });
    this.starter.addEventListener("blur", release);
    this.starter.addEventListener("contextmenu", (e) => e.preventDefault());

    this.mode.addEventListener("change", () => {
      this.inputs.dynoMode = this.mode.value as SimInputs["dynoMode"];
      // a hand-throttle setting from the engine dyno must not drive the car away
      if (this.inputs.dynoMode === "vehicle" && this.lever > 0) {
        this.lever = 0;
        this.renderPedal();
      }
      this.syncTarget();
      this.onModeChange?.(this.inputs.dynoMode);
    });
    this.target.addEventListener("input", () => {
      const v = Number(this.target.value);
      if (this.inputs.dynoMode === "torque") this.inputs.dynoBrakeTorqueNm = v;
      else this.inputs.dynoTargetRpm = v;
      this.syncTarget();
    });
    // warm start and gas ramp: stored in the settings (#66, one source of truth), also on the settings screen
    const warm = this.el.querySelector<HTMLInputElement>('[data-control="warm"]')!;
    const ramp = this.el.querySelector<HTMLSelectElement>('[data-control="gas-ramp"]')!;
    this.warmBox = warm;
    this.rampSel = ramp;
    this.inputs.startWarm = getSettings().startWarm;
    this.syncSettings(getSettings());
    warm.addEventListener("change", () => setSettings({ startWarm: warm.checked }));
    ramp.addEventListener("change", () => setSettings({ gasRamp: Number(ramp.value) as GasRamp }));
    // sound on/off and volume are settings ("Ton", default on): the state survives a reload
    this.muteBtn.addEventListener("click", () => setSettings({ sound: this.muted }));
    this.volume.addEventListener("input", () => {
      this.volumeLevel = clampVolume(Number(this.volume.value));
      this.onSound(this.muted, this.volumeLevel);
    });
    this.volume.addEventListener("change", () => setSettings({ volume: clampVolume(Number(this.volume.value)) }));
    const more = this.el.querySelector<HTMLButtonElement>(".console__more")!;
    more.addEventListener("click", () => {
      const deck = this.el.closest(".deck");
      const open = !deck?.classList.contains("show-more");
      deck?.classList.toggle("show-more", open);
      more.setAttribute("aria-expanded", String(open));
    });
    this.el.querySelector('[data-control="reset"]')!.addEventListener("click", () => this.onReset());

    // pedal lever: pointer drag + keyboard
    const track = this.pedalEl.querySelector<HTMLElement>(".pedal__track")!;
    const fromPointer = (e: PointerEvent) => {
      const r = track.getBoundingClientRect();
      this.lever = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
      this.lever = Math.round(this.lever / 0.01) * 0.01;
      this.renderPedal();
    };
    track.addEventListener("pointerdown", (e) => {
      track.setPointerCapture?.(e.pointerId);
      fromPointer(e);
      // the pedal sits in the sticky control bar: focusing it must not scroll the page to its in-flow place (#175)
      track.focus({ preventScroll: true });
      e.preventDefault();
    });
    track.addEventListener("pointermove", (e) => {
      if (track.hasPointerCapture?.(e.pointerId)) fromPointer(e);
    });
    // on the chassis dyno the lever is the car's gas pedal: it springs back when the finger/mouse lets go.
    // On the engine dyno it stays where it was put (hand throttle for steady points).
    const springBack = () => this.springBack();
    track.addEventListener("pointerup", springBack);
    track.addEventListener("pointercancel", springBack);
    track.addEventListener("lostpointercapture", springBack);
    track.addEventListener("keydown", (e) => {
      const map: Record<string, number> = { ArrowUp: PEDAL_STEP, ArrowRight: PEDAL_STEP, ArrowDown: -PEDAL_STEP, ArrowLeft: -PEDAL_STEP, PageUp: 0.25, PageDown: -0.25 };
      if (e.key in map) {
        this.nudge(map[e.key]!);
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === "Home" || e.key === "End") {
        this.lever = e.key === "End" ? 1 : 0;
        this.renderPedal();
        e.preventDefault();
        e.stopPropagation();
      }
    });
  }

  /** Global keyboard handling (called by the app for keydown/keyup on the document). */
  handleKey(e: KeyboardEvent, down: boolean): boolean {
    const t = e.target as HTMLElement | null;
    const tag = t?.tagName;
    const typing = tag === "INPUT" && !["checkbox", "radio", "range"].includes((t as HTMLInputElement).type) || tag === "SELECT" || tag === "TEXTAREA";
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return false;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const activatable = tag === "BUTTON" || t?.getAttribute("role") === "button" || (tag === "INPUT" && ["checkbox", "radio"].includes((t as HTMLInputElement).type));
    if (key === "i") {
      if (down && !e.repeat) {
        this.setIgnition(!this.inputs.ignition);
      }
      return true;
    }
    if (key === "a") {
      if (e.repeat) return true;
      this.starterKey = down;
      this.updateStarter();
      return true;
    }
    if (key === "s") {
      if (!e.repeat) {
        this.brakeKey = down;
        this.renderBrake();
      }
      return true;
    }
    if (key === "p") {
      if (down && !e.repeat && this.inputs.dynoMode === "vehicle") this.onPark();
      return this.inputs.dynoMode === "vehicle";
    }
    if (key === "w" || (key === " " && !activatable)) {
      if (e.repeat) return true;
      this.gasHeld = down;
      this.renderPedal();
      return true;
    }
    const onSlider = tag === "INPUT" && (t as HTMLInputElement).type === "range" || tag === "SELECT" || t?.getAttribute("role") === "radiogroup" || (tag === "INPUT" && (t as HTMLInputElement).type === "radio");
    // chassis dyno: the lever keys work like a held pedal and spring back on key release
    if (!down && !onSlider && LEVER_KEYS.has(key) && this.inputs.dynoMode === "vehicle") {
      this.springBack();
      return true;
    }
    if (!onSlider && down && (key === "ArrowUp" || key === "ArrowDown")) {
      this.nudge(key === "ArrowUp" ? PEDAL_STEP : -PEDAL_STEP);
      return true;
    }
    return false;
  }

  /**
   * On the chassis dyno the gas lever is a pedal: back to 0 when let go – unless the settings say "Handgas"
   * (throttle "hold"), then it stays like on the engine dyno.
   */
  private springBack() {
    if (this.inputs.dynoMode !== "vehicle" || this.lever === 0 || getSettings().throttle === "hold") return;
    this.lever = 0;
    this.renderPedal();
  }

  /** Per frame from the app: parking brake applied, Auto-Hold on, button usable (chassis dyno). DOM only on change. */
  renderPark(held: boolean, autoHold: boolean, enabled: boolean, moving = false) {
    const key = `${held}|${autoHold}|${enabled}|${moving}`;
    if (key === this.parkKey) return;
    this.parkKey = key;
    const b = this.parkEl;
    b.classList.toggle("is-held", held);
    b.setAttribute("aria-pressed", String(held));
    b.disabled = !enabled;
    // applied while rolling it brakes the car down: the button reads "Bremst" until the car stands (review PR #92)
    this.parkLabel.textContent = held && moving ? "Bremst" : "Halten";
    b.classList.toggle("is-braking", held && moving);
    const label = enabled ? `${parkLampLabel(held, autoHold, moving)}. ${held ? "Lösen" : "Anziehen"} mit P` : "Feststellbremse: nur auf dem Rollenprüfstand";
    b.setAttribute("aria-label", label);
    b.title = label;
  }

  private renderBrake() {
    const on = this.brakeHeld;
    this.brakeEl.classList.toggle("is-held", on);
    this.brakeEl.setAttribute("aria-pressed", String(on));
  }

  /** Releases held keys when the window loses focus, so held keys never stick (a hand-throttle lever stays). */
  releaseAll() {
    this.gasHeld = false;
    this.gasLevel = 0;
    this.starterKey = false;
    this.brakeKey = false;
    this.springBack();
    this.brakePointers.clear();
    this.brakeBtnKey = false;
    this.renderBrake();
    this.starterPointer = false;
    this.updateStarter();
    this.renderPedal();
  }

  private nudge(d: number) {
    this.lever = clamp(Math.round((this.lever + d) * 100) / 100, 0, 1);
    this.renderPedal();
  }

  /** Ignition on? (the key's switch state) */
  get ignitionOn(): boolean {
    return this.inputs.ignition;
  }

  /** Ignition off (the guided start swaps the engine, #93): the engine spins down. */
  switchOff() {
    if (this.inputs.ignition) this.setIgnition(false);
  }

  /** Electric car (#108): the "Ready" button replaces ignition key and starter (no idle, no cranking). */
  private electric = false;
  setElectric(on: boolean) {
    if (this.electric === on) return;
    this.electric = on;
    // Ready and key + starter share one slot (#154): the CSS shows one of them, the slot keeps its size
    this.el.classList.toggle("is-ev", on);
    this.lastStatus = "";
  }

  private setIgnition(on: boolean) {
    this.q<HTMLButtonElement>("ready").setAttribute("aria-pressed", String(on));
    this.ignition.setAttribute("aria-checked", String(on));
    this.el.classList.toggle("is-ign", on);
    this.inputs.ignition = on;
    if (!on) {
      this.starterKey = false;
      this.starterPointer = false;
      this.updateStarter();
    }
    this.onIgnition(on);
  }

  private updateStarter() {
    const on = (this.starterKey || this.starterPointer) && this.inputs.ignition;
    this.inputs.starter = on;
    this.starter.classList.toggle("is-pressed", this.starterKey || this.starterPointer);
  }

  /**
   * Per frame: the gas key ramps the pedal up with the chosen response (instant / 1 s / 3 s); releasing
   * is 4× faster, like lifting the foot. Returns nothing; updates inputs.pedal.
   */
  tick(dt: number) {
    const target = this.gasHeld ? 1 : 0;
    if (this.gasLevel === target) return;
    if (this.gasRampS <= 0) this.gasLevel = target;
    else {
      const rate = (target > this.gasLevel ? 1 : 4) / this.gasRampS;
      const step = rate * Math.max(0, dt);
      this.gasLevel = target > this.gasLevel ? Math.min(target, this.gasLevel + step) : Math.max(target, this.gasLevel - step);
    }
    this.renderPedal();
  }

  private renderPedal() {
    const p = Math.max(this.gasRampS <= 0 && this.gasHeld ? 1 : this.gasLevel, this.lever);
    this.inputs.pedal = p;
    this.pedalEl.style.setProperty("--p", String(p));
    this.pedalFill.style.transform = `scaleY(${p})`;
    const pct = Math.round(p * 100);
    this.pedalOut.textContent = `${pct} %`;
    const track = this.pedalEl.querySelector(".pedal__track")!;
    track.setAttribute("aria-valuenow", String(pct));
    track.setAttribute("aria-valuetext", `${pct} Prozent${this.gasHeld ? (p >= 1 ? ", Vollgas gehalten" : ", Gas steigt") : ""}`);
    this.pedalEl.classList.toggle("is-held", this.gasHeld);
  }

  setTargetRange(revLimit: number, peakTorque: number) {
    if (this.inputs.dynoMode === "torque") {
      const max = Math.max(50, Math.ceil((peakTorque * 1.2) / 10) * 10);
      this.target.min = "0";
      this.target.max = String(max);
      this.target.step = "5";
      this.inputs.dynoBrakeTorqueNm = clamp(this.inputs.dynoBrakeTorqueNm, 0, max);
      this.target.value = String(this.inputs.dynoBrakeTorqueNm);
    } else {
      this.target.min = "1000";
      this.target.max = String(revLimit);
      this.target.step = "100";
      this.inputs.dynoTargetRpm = clamp(this.inputs.dynoTargetRpm, 1000, revLimit);
      this.target.value = String(this.inputs.dynoTargetRpm);
    }
    this.syncTarget();
  }

  private revLimit = 6000;
  private peakTorque = 300;
  configure(revLimit: number, peakTorque: number) {
    this.revLimit = revLimit;
    this.peakTorque = peakTorque;
    this.setTargetRange(revLimit, peakTorque);
  }

  private syncTarget() {
    const mode = this.inputs.dynoMode;
    this.targetRow.hidden = mode === "free" || mode === "vehicle";
    const lab = this.targetRow.querySelector(".console__target-label")!;
    if (mode === "torque") {
      lab.textContent = "Bremsmoment";
      if (this.target.max !== String(Math.max(50, Math.ceil((this.peakTorque * 1.2) / 10) * 10))) {
        this.setTargetRangeSilently();
      }
      this.targetOut.textContent = `${fmt(this.inputs.dynoBrakeTorqueNm)} Nm`;
    } else {
      lab.textContent = "Solldrehzahl";
      if (this.target.step !== "100") this.setTargetRangeSilently();
      this.targetOut.textContent = `${fmt(this.inputs.dynoTargetRpm)} 1/min`;
    }
    this.target.setAttribute("aria-valuetext", this.targetOut.textContent);
  }

  private setTargetRangeSilently() {
    const mode = this.inputs.dynoMode;
    if (mode === "torque") {
      const max = Math.max(50, Math.ceil((this.peakTorque * 1.2) / 10) * 10);
      this.target.min = "0";
      this.target.max = String(max);
      this.target.step = "5";
      this.target.value = String(this.inputs.dynoBrakeTorqueNm);
    } else {
      this.target.min = "1000";
      this.target.max = String(this.revLimit);
      this.target.step = "100";
      this.target.value = String(this.inputs.dynoTargetRpm);
    }
  }

  /** Settings changed (here or on the settings screen): controls, gas ramp, warm start and pedal side. */
  syncSettings(st: Settings) {
    if (this.muted !== !st.sound || this.volumeLevel !== st.volume) {
      this.muted = !st.sound;
      this.volumeLevel = st.volume;
      this.volume.value = String(st.volume);
      this.renderMute();
      this.onSound(this.muted, this.volumeLevel);
    }
    this.warmBox.checked = st.startWarm;
    this.rampSel.value = String(st.gasRamp);
    this.gasRampS = st.gasRamp;
    if (this.inputs.startWarm !== st.startWarm) {
      this.inputs.startWarm = st.startWarm;
      this.onWarmChange(st.startWarm);
    }
    this.setPedalSide(st.pedalSide);
  }

  private renderMute() {
    this.muteBtn.setAttribute("aria-pressed", String(!this.muted));
    this.muteBtn.textContent = this.muted ? "Ton einschalten" : "Ton ausschalten";
  }

  /** Gas on the right (brake left of it) or mirrored for left hands (#66). DOM order, so Tab follows the eye. */
  setPedalSide(side: Settings["pedalSide"]) {
    // other parts (the shift buttons) sit on the outside, away from the gas lever
    // the P button sits right next to the brake, on its far side from the gas lever (issue #91)
    const others = [...this.pedalsEl.children].filter((c) => c !== this.brakeEl && c !== this.pedalEl && c !== this.parkEl);
    const order = side === "left" ? [this.pedalEl, this.brakeEl, this.parkEl, ...others] : [...others, this.parkEl, this.brakeEl, this.pedalEl];
    const kids = [...this.pedalsEl.children];
    if (order.every((c, i) => kids[i] === c)) return;
    // moving the focused element would drop the focus; restore it
    const focused = document.activeElement as HTMLElement | null;
    this.pedalsEl.append(...order);
    if (focused && this.pedalsEl.contains(focused) && document.activeElement !== focused) focused.focus({ preventScroll: true });
    this.pedalsEl.classList.toggle("pedals--left", side === "left");
  }

  /** Per frame: status line and messages. DOM is touched only when something changes. */
  update(s: EngineState) {
    let status: string;
    const touch = isTouch();
    // touch texts are short: on a phone the status line is one clamped row next to the pedals
    if (this.electric) {
      const ev = s.ev;
      if (!this.inputs.ignition) status = touch ? "Ready antippen" : "Nicht fahrbereit. Drücke Ready oder I.";
      else if (ev && ev.soc <= 0) status = "Akku leer: kein Antrieb.";
      else status = touch ? "Ready: Gas, Bremse" : "Ready. W gibt Gas, S bremst. Gas lupfen rekuperiert.";
    } else if (s.destroyed) status = touch ? "Motor zerstört: zurücksetzen" : "Motor zerstört. Setze ihn zurück, um weiterzumachen.";
    else if (!this.inputs.ignition) status = touch ? "Zündung: Schlüssel antippen" : "Zündung aus. Schalte sie mit I ein.";
    else if (s.running) {
      if (this.inputs.dynoMode === "free") status = touch ? "Motor läuft: Gashebel schieben" : "Motor läuft. Gib Gas mit der Leertaste.";
      else if (this.inputs.dynoMode === "vehicle") status = touch ? "Motor läuft: Gas, Bremse, ▲ ▼" : "Motor läuft. W gibt Gas, S bremst, E und Q schalten.";
      else status = "Motor läuft unter Last.";
    } else if (this.inputs.starter) status = "Starter dreht …";
    else status = touch ? "Bereit: Start gedrückt halten" : "Zündung ein. Halte A, um zu starten.";
    if (status !== this.lastStatus) {
      this.status.textContent = status;
      // the line is clamped to one row (ellipsis): the full text on hover
      this.status.title = status;
      this.lastStatus = status;
      this.starterState.textContent = s.running ? "Motor läuft" : this.inputs.ignition ? "Bereit zum Starten" : "Zündung aus";
    }
    this.el.classList.toggle("is-running", s.running);

    const msgs = [
      ...s.damage.slice(-3).map((d) => ({ sev: d.fatal ? "critical" : "warning", text: `Schaden: ${d.message}`, key: `d${d.code}${d.t.toFixed(1)}` })),
      ...s.warnings.map((w) => ({ sev: w.severity, text: w.message, key: `w${w.code}${w.severity}` })),
    ];
    const key = msgs.map((m) => m.key).join("|");
    if (key === this.lastMsgKey) return;
    this.lastMsgKey = key;
    this.messages.replaceChildren();
    for (const m of msgs) {
      const p = document.createElement("p");
      p.className = `note note--${m.sev}`;
      p.textContent = m.text;
      this.messages.append(p);
    }
    this.messages.hidden = msgs.length === 0;
  }
}
