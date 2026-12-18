// Ladesitzung (#108): charger choice, live kW/SoC curve, time to 80 %, kWh and cost, "Vorspulen". One panel for the
// sandbox (in a dialog, ChargeDialog) and the career's Ladesäule. Physics: ChargeSession (src/core/charging.ts).
import { CHARGERS, CHARGER_IDS, ChargeSession, chargeSpecOf } from "../core/index.ts";
import type { ChargeLimit, ChargeSessionState, ChargerId, EvConfig } from "../core/index.ts";
import { fitCanvas, tokens } from "./canvas.ts";
import { fmt } from "./format.ts";

export interface ChargePanelOptions {
  ev: EvConfig;
  /** SoC (0 … 1) and pack temperature now. */
  soc: number;
  tempC: number;
  ambientC?: number;
  /** Target choices; the first is preselected. Default 80 / 90 / 100 %. */
  targets?: { label: string; soc: number }[];
  /** Offered chargers (default: all, DC only where the car has a DC socket). */
  chargers?: ChargerId[];
  /** Career: money left, €; the session stops when it is spent. */
  budgetEur?: number;
  /** Time lapse: session seconds per real second (default 60: one minute per second). */
  speed?: number;
}

export const LIMIT_TEXT: Record<ChargeLimit, string> = {
  car: "Ladekurve des Autos", temperature: "Akkutemperatur", charger: "Ladesäule", voltage: "Spannung (Booster)", cell: "Zellspannung (CV)", full: "Akku voll", "no-dc": "kein DC-Anschluss",
};

const pct = (soc: number) => `${fmt(soc * 100)} %`;
const mmss = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")} min` : "–");
const minText = (m: number) => (!Number.isFinite(m) ? "nicht erreichbar" : m >= 90 ? `${fmt(m / 60, 1)} h` : `${fmt(m)} min`);

export class ChargePanel {
  readonly el: HTMLElement;
  /** Called when the player is done ("Fertig"), with the last state (null = nothing charged). */
  onDone: (s: Readonly<ChargeSessionState> | null) => void = () => {};
  private session!: ChargeSession;
  private preview: Readonly<ChargeSessionState> | null = null;
  private running = false;
  private raf = 0;
  private last = 0;
  private charger: ChargerId;
  private target: number;
  private readonly canvas: HTMLCanvasElement;
  private out: Record<string, HTMLElement> = {};

  constructor(private o: ChargePanelOptions) {
    const spec = chargeSpecOf(o.ev);
    const ids = (o.chargers ?? CHARGER_IDS).filter((id) => CHARGERS[id].kind === "ac" || spec.dcPeakKw > 0);
    this.charger = ids.includes("sc-v3") ? "sc-v3" : ids.at(-1) ?? "ac11";
    const targets = o.targets ?? [{ label: "80 %", soc: 0.8 }, { label: "90 %", soc: 0.9 }, { label: "100 %", soc: 1 }];
    this.target = targets[0]!.soc;
    const el = document.createElement("div");
    el.className = "chargep";
    el.innerHTML = `
      <div class="chargep__row">
        <label class="chargep__field"><span>Ladesäule</span><select data-control="charger">${ids.map((id) => `<option value="${id}">${CHARGERS[id].label} · ${fmt(CHARGERS[id].priceEurKwh, 2)} €/kWh</option>`).join("")}</select></label>
        <div class="chargep__field" role="radiogroup" aria-label="Laden bis"><span>Laden bis</span><div class="chargep__targets">${targets.map((t) => `<button type="button" class="btn btn--small" role="radio" aria-checked="false" data-target="${t.soc}">${t.label}</button>`).join("")}</div></div>
      </div>
      <p class="chargep__hint" data-o="hint" hidden></p>
      <canvas class="chargep__curve" data-o="curve" role="img" aria-label="Ladeleistung über dem Ladezustand"></canvas>
      <dl class="chargep__vals num">
        <div><dt>Ladezustand</dt><dd data-o="soc">–</dd></div>
        <div><dt>Leistung</dt><dd data-o="kw">–</dd></div>
        <div><dt>Bis 80 %</dt><dd data-o="eta80">–</dd></div>
        <div><dt>Bis Ziel</dt><dd data-o="eta">–</dd></div>
        <div><dt>Ladezeit</dt><dd data-o="t">–</dd></div>
        <div><dt>Energie</dt><dd data-o="kwh">–</dd></div>
        <div><dt>Kosten</dt><dd data-o="eur">–</dd></div>
        <div><dt>Akku</dt><dd data-o="temp">–</dd></div>
        <div class="chargep__wide"><dt>Begrenzt durch</dt><dd data-o="limit">–</dd></div>
      </dl>
      <div class="chargep__actions">
        <button type="button" class="btn btn--primary" data-control="charge-start">Laden starten</button>
        <button type="button" class="btn" data-control="charge-ff" title="Springt ans Ziel: Zeit, Energie und Kosten wie beim echten Laden.">Vorspulen</button>
        <button type="button" class="btn" data-control="charge-done">Fertig</button>
      </div>`;
    this.el = el;
    el.querySelectorAll<HTMLElement>("[data-o]").forEach((n) => (this.out[n.dataset.o!] = n));
    this.canvas = this.out.curve as HTMLCanvasElement;
    const sel = el.querySelector<HTMLSelectElement>("[data-control=charger]")!;
    sel.value = this.charger;
    sel.addEventListener("change", () => {
      this.charger = sel.value as ChargerId;
      this.restart();
    });
    el.querySelectorAll<HTMLButtonElement>("[data-target]").forEach((b) =>
      b.addEventListener("click", () => {
        this.target = Number(b.dataset.target);
        this.restart();
      }),
    );
    el.querySelector("[data-control=charge-start]")!.addEventListener("click", () => this.toggle());
    el.querySelector("[data-control=charge-ff]")!.addEventListener("click", () => this.fastForward());
    el.querySelector("[data-control=charge-done]")!.addEventListener("click", () => {
      this.stop();
      this.onDone(this.session.state.t > 0 ? this.session.state : null);
    });
    this.restart();
  }

  get state(): Readonly<ChargeSessionState> {
    return this.session.state;
  }

  /** New session from the start values (charger or target changed): only before charging began. */
  private restart() {
    const st = this.session?.state;
    const from = st && st.t > 0 ? { soc: st.soc, tempC: st.tempC } : { soc: this.o.soc, tempC: this.o.tempC };
    if (st && st.t > 0) {
      // charger or target changed mid-session: continue from here, keep the money and energy so far
      this.o = { ...this.o, soc: from.soc, tempC: from.tempC, budgetEur: this.o.budgetEur === undefined ? undefined : this.o.budgetEur - st.costEur };
    }
    this.stop();
    this.etaCache.clear();
    this.session = new ChargeSession(this.o.ev, this.charger, { ...from, ambientC: this.o.ambientC, targetSoc: Math.max(from.soc, this.target) });
    this.preview = new ChargeSession(this.o.ev, this.charger, { ...from, ambientC: this.o.ambientC, targetSoc: 1 }).fastForward();
    this.el.querySelectorAll<HTMLButtonElement>("[data-target]").forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.target) === this.target)));
    const hint = this.out.hint!;
    const cold = CHARGERS[this.charger].kind === "dc" && this.o.tempC < 20;
    hint.hidden = !cold && !(this.session.state.done && this.session.state.soc < this.target);
    hint.textContent = cold
      ? `Akku kalt (${fmt(this.o.tempC)} °C): Er lädt langsam und wird an der Säule erst aufgeheizt. Tipp: vorher „Akku vorheizen“.`
      : "Mit dieser Säule lädt das Auto nicht.";
    this.render();
  }

  private toggle() {
    if (this.running) return this.stop();
    if (this.session.state.done) return;
    this.running = true;
    this.last = 0;
    this.raf = requestAnimationFrame(this.tick);
    this.render();
  }

  private stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.session) this.render();
  }

  private budgetLeft(): number {
    return this.o.budgetEur === undefined ? Infinity : this.o.budgetEur - this.session.state.costEur;
  }

  private tick = (now: number) => {
    if (!this.running) return;
    const dt = this.last ? Math.min(0.25, (now - this.last) / 1000) : 0;
    this.last = now;
    this.advance(dt * (this.o.speed ?? 60));
    if (this.session.state.done || this.budgetLeft() <= 0) this.running = false;
    this.render();
    if (this.running) this.raf = requestAnimationFrame(this.tick);
  };

  /** Charges for `s` session seconds, stopping where the money runs out (career). */
  private advance(s: number) {
    const ses = this.session;
    let left = s;
    while (left > 0 && !ses.state.done && this.budgetLeft() > 0) {
      ses.step(Math.min(10, left));
      left -= 10;
    }
  }

  /** "Vorspulen": to the target (or as far as the money goes). */
  fastForward() {
    this.stop();
    if (this.o.budgetEur === undefined) this.session.fastForward();
    else this.advance(24 * 3600);
    this.render();
  }

  dispose() {
    this.stop();
  }

  redraw() {
    this.render();
  }

  /** Minutes to a SoC, recomputed every 5 session minutes (a whole AC session is 20 000 steps), else counted down. */
  private etaCache = new Map<number, { t: number; min: number }>();
  private eta(soc: number): number {
    const s = this.session.state;
    const c = this.etaCache.get(soc);
    if (c && s.t - c.t < 300 && s.t >= c.t) return Math.max(0, c.min - (s.t - c.t) / 60);
    const min = this.session.minutesTo(soc);
    this.etaCache.set(soc, { t: s.t, min });
    return min;
  }

  private render() {
    const s = this.session.state;
    const put = (k: string, v: string) => this.out[k]!.textContent !== v && (this.out[k]!.textContent = v);
    put("soc", pct(s.soc));
    put("kw", this.running || s.t > 0 ? `${fmt(s.kw)} kW` : `${fmt(this.preview?.points[1]?.kw ?? 0)} kW`);
    put("eta80", s.soc >= 0.8 ? "erreicht" : minText(this.eta(0.8)));
    put("eta", s.done ? (s.soc >= s.targetSoc - 1e-3 ? "fertig" : "Stopp") : minText(this.eta(s.targetSoc)));
    put("t", mmss(s.t));
    put("kwh", `${fmt(s.gridKwh, 1)} kWh`);
    put("eur", `${fmt(s.costEur, 2)} €`);
    put("temp", `${fmt(s.tempC)} °C${s.heating ? " · heizt" : ""}`);
    put("limit", this.budgetLeft() <= 0 ? "Geld" : LIMIT_TEXT[s.limit]);
    const start = this.el.querySelector<HTMLButtonElement>("[data-control=charge-start]")!;
    const txt = this.running ? "Pause" : s.done || this.budgetLeft() <= 0 ? "Fertig geladen" : s.t > 0 ? "Weiter laden" : "Laden starten";
    if (start.textContent !== txt) start.textContent = txt;
    start.disabled = !this.running && (s.done || this.budgetLeft() <= 0);
    this.el.querySelector<HTMLButtonElement>("[data-control=charge-ff]")!.disabled = s.done || this.budgetLeft() <= 0;
    this.el.dataset.state = this.running ? "charging" : s.done ? "done" : "idle";
    this.draw();
  }

  /** kW over SoC: the expected curve (dashed) and the charged part (solid). */
  private draw() {
    if (!this.canvas.isConnected) return;
    const { ctx, w, h } = fitCanvas(this.canvas);
    const t = tokens();
    ctx.clearRect(0, 0, w, h);
    const padL = 34, padB = 18, padT = 8, padR = 8;
    const pw = Math.max(1, w - padL - padR), ph = Math.max(1, h - padT - padB);
    const prev = this.preview?.points ?? [];
    const top = Math.max(10, ...prev.map((p) => p.kw), ...this.session.state.points.map((p) => p.kw)) * 1.1;
    const X = (soc: number) => padL + soc * pw;
    const Y = (kw: number) => padT + ph - (kw / top) * ph;
    ctx.font = `11px ${t.fontNum}`;
    ctx.fillStyle = t.alu;
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    for (const s of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      ctx.beginPath();
      ctx.moveTo(X(s), padT);
      ctx.lineTo(X(s), padT + ph);
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.fillText(`${s * 100}`, X(s), h - 4);
    }
    const step = top > 200 ? 100 : top > 80 ? 50 : top > 20 ? 10 : 2;
    ctx.textAlign = "right";
    for (let k = 0; k <= top; k += step) {
      ctx.beginPath();
      ctx.moveTo(padL, Y(k));
      ctx.lineTo(padL + pw, Y(k));
      ctx.stroke();
      ctx.fillText(`${k}`, padL - 4, Y(k) + 4);
    }
    // 80 % mark
    ctx.strokeStyle = t.signal;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(X(0.8), padT);
    ctx.lineTo(X(0.8), padT + ph);
    ctx.stroke();
    const line = (pts: readonly { soc: number; kw: number }[], col: string, width: number, dash: number[]) => {
      if (pts.length < 2) return;
      ctx.setLineDash(dash);
      ctx.strokeStyle = col;
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(X(p.soc), Y(p.kw)) : ctx.moveTo(X(p.soc), Y(p.kw))));
      ctx.stroke();
    };
    line(prev.slice(1), "rgba(200,210,205,0.55)", 1.5, [4, 4]);
    const live = this.session.state.points.slice(1);
    line(live, "#44d7ff", 2.5, []);
    ctx.setLineDash([]);
    this.canvas.dataset.points = String(live.length);
    ctx.fillStyle = t.alu;
    ctx.textAlign = "left";
    ctx.fillText("kW", 2, padT + 9);
  }
}

/** Sandbox: the panel in a modal dialog. `open` returns the final state on "Fertig" (null = nothing charged). */
export class ChargeDialog {
  readonly el: HTMLDialogElement;
  private panel: ChargePanel | null = null;
  private resolve: ((s: Readonly<ChargeSessionState> | null) => void) | null = null;

  constructor() {
    const d = document.createElement("dialog");
    d.className = "routepick chargedlg";
    d.setAttribute("aria-labelledby", "chargedlg-title");
    d.innerHTML = `<div class="routepick__form"><h2 class="routepick__title" id="chargedlg-title">Laden</h2><p class="routepick__lead">Echte Ladekurve: viel Leistung bei leerem Akku, ab 80 % wird es zäh. Kalt lädt der Akku langsam.</p><div data-slot="panel"></div></div>`;
    d.addEventListener("close", () => this.finish(this.panel && this.panel.state.t > 0 ? this.panel.state : null));
    this.el = d;
  }

  open(o: ChargePanelOptions): Promise<Readonly<ChargeSessionState> | null> {
    this.panel?.dispose();
    const p = new ChargePanel(o);
    this.panel = p;
    this.el.querySelector("[data-slot=panel]")!.replaceChildren(p.el);
    p.onDone = (s) => {
      this.finish(s);
      this.el.close();
    };
    if (typeof this.el.showModal === "function") this.el.showModal();
    else this.el.setAttribute("open", "");
    requestAnimationFrame(() => p.redraw());
    return new Promise((r) => (this.resolve = r));
  }

  private finish(s: Readonly<ChargeSessionState> | null) {
    this.panel?.dispose();
    const r = this.resolve;
    this.resolve = null;
    r?.(s);
  }
}
