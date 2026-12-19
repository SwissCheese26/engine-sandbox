// Karriere (#42, v1): the garage hub (car in the middle, doors to Rennen, Werkstatt, Tankstelle, Jobs), chapter 1 of
// the story as short dialogue scenes, and every money action as a drive: the App runs in race mode (App.race), the
// timing and opponents come from src/data/career-race.ts, the economy from src/data/career.ts.
import type { EvConfig, Terrain } from "../core/index.ts";
import {
  CAREER_AMBIENT_C, CHAPTER1, EVENTS, packTempOf, JOB1, PARTS, PART_LABEL, SCENES, STATION_M, STOP_WINDOW, WHO, activeCar, atStop, carValue, chapterGoals,
  eventOpen, fuelCost, jobPay, libOf, loadCareer, newCareer, openObjectives, partPrice, prizeFor, repairAllCost, repairCost, saveCareer,
  maxBet, purseOf, settleSideJobs, sideJobAvailable, sideJobPay, stagePrice, stagePs, wearAfterRun, type CareerCar, type CareerState, type Part, type RaceEvent, type RunWear, type Scene,
} from "../data/career.ts";
import {
  DragTimer, QUARTER_M, ROLLOUT_M, VMAX_DIST_M, cachedBotRun, dragScore, indexOf, opponentEntries, opponentsFor, rank, vmaxScore,
  type DragResult, type FieldEntry,
} from "../data/career-race.ts";
import { libraryConfig } from "../data/engine-library.ts";
import { STAGE_LABELS, type TuningStage } from "../data/tuning.ts";
import { mountApp, type App } from "./app.ts";
import { fmt } from "./format.ts";
import { ChargePanel } from "./charge-panel.ts";
import { setPendingSetup } from "./sandbox-setup.ts";
import { getSettings } from "./settings.ts";
import { sandboxSnapshot } from "./career-storage.ts";

const eur = (v: number) => `${Math.round(v).toLocaleString("de-DE")} €`;
const sec = (v: number) => `${fmt(v, 2)} s`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type DriveKind = "drag" | "vmax" | "station" | "job";

interface DriveOutcome {
  wear: RunWear;
  fuelUsedL: number;
  timeS: number;
  drag?: DragResult;
  vmaxKmh?: number;
  aborted?: boolean;
  /** Red light: left (or on the gas) this long before green, s (negative). */
  redLightS?: number;
}

export class CareerScreen {
  readonly el: HTMLElement;
  readonly heading: HTMLElement;
  private body: HTMLElement;
  private moneyEl: HTMLElement;
  private talk: HTMLDialogElement;
  private c: CareerState | null = null;
  private app: App | null = null;
  private shownMoney = 0;
  private moneyRaf = 0;
  /** Counts the visits of the career screen: an async start checks it is still the same visit. */
  private visit = 0;

  constructor() {
    const el = document.createElement("div");
    el.className = "career";
    el.innerHTML = `
      <header class="career__top">
        <a class="btn btn--small" href="#menu">Menü</a>
        <h1 class="career__title" tabindex="-1">Heinz' Werkstatt</h1>
        <b class="career__money num" data-c="money" aria-live="polite">–</b>
      </header>
      <div class="career__body" data-c="body"></div>
      <dialog class="talk" aria-labelledby="talk-who"></dialog>`;
    this.el = el;
    this.heading = el.querySelector(".career__title")!;
    this.body = el.querySelector("[data-c=body]")!;
    this.moneyEl = el.querySelector("[data-c=money]")!;
    this.talk = el.querySelector("dialog.talk")!;
  }

  enter() {
    this.c = loadCareer();
    if (this.c) this.setMoney(this.c.money, false);
    this.c ? this.hub() : this.start();
  }

  leave() {
    // a drive still waiting for its opponents must not start once the player has left
    this.visit++;
    this.stopDrive();
    if (this.talk.open) this.talk.close();
  }

  // --- persistence and money ----------------------------------------------------------------------------------

  private save() {
    if (this.c) saveCareer(this.c);
  }

  /** Cash counter: counts to the new balance (reward feedback). */
  private setMoney(v: number, animate = true) {
    cancelAnimationFrame(this.moneyRaf);
    const from = this.shownMoney;
    if (!animate || from === v) {
      this.shownMoney = v;
      this.moneyEl.textContent = eur(v);
      return;
    }
    const t0 = performance.now();
    this.moneyEl.classList.toggle("is-up", v > from);
    this.moneyEl.classList.toggle("is-down", v < from);
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 900);
      this.shownMoney = from + (v - from) * (1 - (1 - k) ** 3);
      this.moneyEl.textContent = eur(this.shownMoney);
      if (k < 1) this.moneyRaf = requestAnimationFrame(tick);
      else this.moneyEl.classList.remove("is-up", "is-down");
    };
    this.moneyRaf = requestAnimationFrame(tick);
  }

  private pay(delta: number) {
    if (!this.c) return;
    this.c.money = Math.round((this.c.money + delta) * 100) / 100;
    this.save();
    this.setMoney(this.c.money);
  }

  // --- screens ------------------------------------------------------------------------------------------------

  private show(html: string, view: string) {
    this.el.dataset.view = view;
    this.body.innerHTML = html;
    window.scrollTo(0, 0);
  }

  private on(sel: string, fn: (b: HTMLElement) => void) {
    this.body.querySelectorAll<HTMLElement>(sel).forEach((b) => b.addEventListener("click", () => fn(b)));
  }

  private start() {
    this.moneyEl.textContent = "";
    this.show(`
      <section class="plate career__intro">
        <h2>Karriere</h2>
        <p>Dein Onkel hat dir seine Werkstatt und eine alte Schrottkarre vererbt. Fahr Rennen, verdien Geld, schlag die Nightline-Crew.</p>
        <button type="button" class="btn btn--primary" data-act="new">Neue Karriere</button>
      </section>`, "start");
    this.on("[data-act=new]", () => this.newCareer());
  }

  private newCareer() {
    this.c = newCareer();
    this.save();
    this.setMoney(this.c.money, false);
    this.hub();
    this.scene(SCENES.intro!);
  }

  private hub() {
    const c = this.c!;
    const car = activeCar(c);
    const lib = libOf(car);
    const tank = lib.setup.tankL ?? 50;
    const next = openObjectives(c)[0];
    const goals = chapterGoals(c);
    const bars = PARTS.map((p) => `<li><span>${PART_LABEL[p]}</span><meter min="0" max="100" low="40" high="70" optimum="100" value="${car.cond[p]}"></meter><b class="num">${fmt(car.cond[p])} %</b></li>`).join("");
    const door = (act: string, title: string, sub: string, hot = false) =>
      `<button type="button" class="gdoor${hot ? " is-hot" : ""}" data-act="${act}"><span class="gdoor__title">${title}</span><span class="gdoor__sub">${sub}</span></button>`;
    const hot = (id: string) => next?.id === id || (id === "races" && (next?.id === "drag1" || next?.id === "rival1"));
    this.show(`
      <section class="garage">
        <div class="garage__car" data-c="car">
          <h2 class="garage__name">${esc(lib.name)}</h2>
          <p class="garage__meta num">${fmt(car.km)} km · ${STAGE_LABELS[car.stage]} · Wert ${eur(carValue(car))}</p>
          <p class="garage__tank"><span>Tank</span><meter min="0" max="${tank}" low="${tank * 0.15}" optimum="${tank}" value="${car.fuelL}"></meter><b class="num" data-c="fuel">${fmt(car.fuelL, 1)} l</b></p>
          <ul class="garage__cond">${bars}</ul>
        </div>
        <div class="garage__doors">
          ${door("races", "Rennen", "Viertelmeile, Vmax, Duell", hot("races"))}
          ${door("shop", "Werkstatt", `Reparatur ${eur(repairAllCost(car))}, Tuning`)}
          ${door("station", "Tankstelle", `${fmt(STATION_M / 1000, 1)} km die Straße runter`, hot("tank1"))}
          ${door("jobs", "Jobs", "Lieferfahrten", hot("job1"))}
        </div>
        <section class="plate chapter">
          <h3>Kapitel 1: Die Schrottkarre</h3>
          <p class="chapter__next">${next ? `Nächstes Ziel: <b>${next.title}</b>` : "Kapitel 1 geschafft. Kapitel 2 kommt bald."}</p>
          <ul class="chapter__goals">${goals.map((g) => `<li class="${g.done ? "is-done" : ""}"><span>${g.done ? "✔" : "○"} ${g.label}</span><small>${g.progress}</small></li>`).join("")}</ul>
        </section>
        <div class="garage__foot">
          ${sideJobAvailable(c) ? `<button type="button" class="btn" data-act="side">Nebenjob bei Gerd (+${eur(sideJobPay(c))})</button>` : ""}
          <button type="button" class="btn btn--small" data-act="reset">Neue Karriere</button>
        </div>
      </section>`, "hub");
    this.on("[data-act=races]", () => this.races());
    this.on("[data-act=shop]", () => this.shop());
    this.on("[data-act=station]", () => void this.drive("station"));
    this.on("[data-act=jobs]", () => this.jobs());
    this.on("[data-act=side]", () => {
      const first = c.sideJobs === 0;
      this.pay(sideJobPay(c));
      c.sideJobs++;
      this.save();
      this.scene({ id: "side", lines: [["gerd", first ? "Danke fürs Sortieren. Hier, für den Sprit." : "Schon wieder? Mehr als Kleingeld ist heute nicht drin. Fahr lieber einen Auftrag."]] }, () => this.hub());
    });
    this.on("[data-act=reset]", () => {
      if (confirm("Neue Karriere beginnen? Der jetzige Spielstand geht verloren.")) this.newCareer();
    });
  }

  private back(): string {
    return `<button type="button" class="btn btn--small career__back" data-act="hub">Zur Werkstatt</button>`;
  }

  private races() {
    const c = this.c!;
    const car = activeCar(c);
    const rows = EVENTS.map((e) => {
      const open = eventOpen(c, e);
      const done = e.objective && c.done.includes(e.objective);
      return `<li class="plate ev${open ? "" : " is-locked"}">
        <h3>${e.title}${done ? " ✔" : ""}</h3><p>${e.where}</p>
        <p class="num">Preisgeld bis ${eur(e.purse)}${e.entry ? ` · Startgeld ${eur(e.entry)}` : ""}</p>
        ${open ? `<button type="button" class="btn btn--primary" data-ev="${e.id}">Starten</button>` : `<p class="ev__lock">Gesperrt: erst ${CHAPTER1.find((o) => o.id === CHAPTER1.find((x) => x.id === e.objective)?.after)?.title ?? "den ersten Lieferauftrag fahren"}</p>`}
      </li>`;
    }).join("");
    this.show(`${this.back()}<h2 class="career__h">Rennen</h2><ul class="evs">${rows}</ul>`, "races");
    this.on("[data-act=hub]", () => this.hub());
    this.on("[data-ev]", (b) => {
      const e = EVENTS.find((x) => x.id === b.dataset.ev)!;
      if (car.fuelL < 0.3) return this.scene({ id: "nofuel", lines: [["gerd", "Mit leerem Tank kommst du nicht mal an die Startlinie. Erst tanken."]] });
      if (car.cond.engine <= 0) return this.scene({ id: "dead", lines: [["gerd", "Der Motor ist hin. Ab in die Werkstatt."]] });
      if (c.money < e.entry) return this.scene({ id: "broke", lines: [["gerd", "Das Startgeld hast du nicht. Fahr einen Job oder hilf mir beim Sortieren."]] });
      void this.drive(e.type, e);
    });
  }

  private jobs() {
    const first = !this.c!.done.includes("job1");
    this.show(`${this.back()}<h2 class="career__h">Jobs</h2>
      <section class="plate ev"><h3>${JOB1.title}</h3>
        <p>${fmt(JOB1.distM / 1000)} km durchs Mittelgebirge. Beim Kunden anhalten.</p>
        <p class="num">Zeit bis ${fmt(JOB1.limitS / 60)} min · Sprit bis ${fmt(JOB1.budgetL, 1)} l · Lohn ${eur(JOB1.pay)}</p>
        <p>${first ? "Gerds Auftrag für das Kapitel." : "Wiederholbar: Gerd hat immer was zu liefern."}</p>
        <button type="button" class="btn btn--primary" data-act="job">Losfahren</button>
      </section>`, "jobs");
    this.on("[data-act=hub]", () => this.hub());
    this.on("[data-act=job]", () => {
      if (activeCar(this.c!).fuelL < 0.3) return this.scene({ id: "nofuel", lines: [["gerd", "Erst tanken, sonst schiebst du."]] });
      void this.drive("job");
    });
  }

  private shop() {
    const c = this.c!;
    const car = activeCar(c);
    const lib = libOf(car);
    const parts = PARTS.map((p) => {
      const cost = repairCost(p, car.cond[p], lib);
      return `<li><span>${PART_LABEL[p]} <b class="num">${fmt(car.cond[p])} %</b></span>
        <button type="button" class="btn btn--small" data-fix="${p}" ${cost === 0 || c.money < cost ? "disabled" : ""}>${cost === 0 ? "in Ordnung" : `Reparieren ${eur(cost)}`}</button></li>`;
    }).join("");
    const stages = ([1, 2, 3] as const).map((s) => {
      const owned = car.stage >= s;
      const price = stagePrice(lib.engineId, s);
      const can = !owned && car.stage === s - 1 && c.money >= price;
      return `<li><span>${STAGE_LABELS[s]} <small>${s === 1 ? "Software" : s === 2 ? "Ansaugung, Abgas" : "Nocke, Verdichtung"}</small></span>
        <button type="button" class="btn btn--small" data-stage="${s}" ${can ? "" : "disabled"}>${owned ? "eingebaut" : `Kaufen ${eur(price)}`}</button></li>`;
    }).join("");
    this.show(`${this.back()}<h2 class="career__h">Werkstatt</h2>
      <section class="plate shop"><h3>Reparatur</h3><ul class="shop__list">${parts}</ul>
        <p class="shop__note">Neupreise: ${PARTS.map((p) => `${PART_LABEL[p]} ${eur(partPrice(p, lib))}`).join(", ")}.</p></section>
      <section class="plate shop"><h3>Tuning (Werkbank)</h3><ul class="shop__list">${stages}</ul></section>
      <div class="dyno" data-c="dyno" hidden></div>`, "shop");
    this.on("[data-act=hub]", () => this.hub());
    this.on("[data-fix]", (b) => {
      const p = b.dataset.fix as Part;
      const cost = repairCost(p, car.cond[p], lib);
      if (c.money < cost) return;
      car.cond[p] = 100;
      this.pay(-cost);
      this.shop();
    });
    this.on("[data-stage]", (b) => {
      const s = Number(b.dataset.stage) as 1 | 2 | 3;
      const price = stagePrice(lib.engineId, s);
      if (c.money < price || car.stage !== s - 1) return;
      const before = stagePs(lib.engineId, car.stage);
      car.stage = s as TuningStage;
      const after = stagePs(lib.engineId, car.stage);
      this.pay(-price);
      this.shop();
      this.dynoPull(before, after);
    });
  }

  /** Short before/after dyno pull of a bought tuning step: two bars that grow to the simulated peak power. */
  private dynoPull(before: number, after: number) {
    const d = this.body.querySelector<HTMLElement>("[data-c=dyno]")!;
    const max = Math.max(before, after) * 1.1;
    d.hidden = false;
    d.innerHTML = `<h3>Prüfstandslauf</h3>
      <p class="dyno__row"><span>vorher</span><i style="--w:${(before / max) * 100}%"></i><b class="num">${fmt(before)} PS</b></p>
      <p class="dyno__row is-after"><span>nachher</span><i style="--w:${(after / max) * 100}%"></i><b class="num">${fmt(after)} PS</b></p>
      <p class="dyno__say"><b>Gerd:</b> ${after - before >= 3 ? `${fmt(after - before)} PS mehr. Das merkst du.` : "Kaum mehr Spitzenleistung, dafür hat es auch fast nichts gekostet. Ein Sauger lebt von Luft, nicht von Software."}</p>`;
  }

  // --- dialogue ----------------------------------------------------------------------------------------------

  /** Short dialogue: one line at a time, choices at the end. */
  private scene(s: Scene, done?: () => void) {
    let i = 0;
    const d = this.talk;
    const render = () => {
      const [who, text] = s.lines[i]!;
      const last = i === s.lines.length - 1;
      const money = this.c?.money ?? 0;
      const choices = last && s.choices ? s.choices.map((ch, k) => `<button type="button" class="btn" data-choice="${k}" ${(ch.bet ?? 0) > money ? "disabled" : ""}>${ch.label}</button>`).join("") : `<button type="button" class="btn btn--primary" data-next>Weiter</button>`;
      d.innerHTML = `<p class="talk__who talk__who--${who}" id="talk-who">${WHO[who]}</p><p class="talk__line">${esc(text)}</p><div class="talk__btns">${choices}</div>`;
      d.querySelector<HTMLElement>("button")?.focus();
      d.querySelector("[data-next]")?.addEventListener("click", () => {
        if (!last) {
          i++;
          return render();
        }
        d.close();
        done?.();
      });
      d.querySelectorAll<HTMLElement>("[data-choice]").forEach((b) =>
        b.addEventListener("click", () => {
          const ch = s.choices![Number(b.dataset.choice)]!;
          if (this.c && ch.bet !== undefined) {
            this.c.bet = maxBet(this.c, ch.bet);
            this.save();
          }
          s = { id: `${s.id}-reply`, lines: [["dennis", ch.reply]] };
          i = 0;
          render();
        }),
      );
    };
    render();
    if (!d.open) d.showModal();
  }

  private complete(objective: string | undefined, then: () => void) {
    const c = this.c!;
    const o = CHAPTER1.find((x) => x.id === objective);
    if (!o || c.done.includes(o.id)) return then();
    c.done.push(o.id);
    this.save();
    if (o.scene) this.scene(SCENES[o.scene]!, then);
    else then();
  }

  // --- driving ------------------------------------------------------------------------------------------------

  private stopDrive() {
    this.app?.dispose();
    this.app = null;
    // after dispose: the App saves its trip and tank while it is taken down
    this.restoreSandbox?.();
    this.restoreSandbox = null;
    removeEventListener("pagehide", this.onPageHide);
  }

  private restoreSandbox: (() => void) | null = null;
  /** Registered after the App's own pagehide handlers, so it runs after their saves. */
  private onPageHide = () => this.restoreSandbox?.();

  /** Measures the opponents once (same core, cached), a car per tick so the page stays responsive. */
  private async prepareField(e: RaceEvent, visit: number) {
    const car = activeCar(this.c!);
    const ids = e.rival ? [e.rival.carId] : opponentsFor(car.carId, e.id).map((o) => o.carId);
    const type = e.type === "vmax" ? "vmax" : "drag";
    for (const id of [car.carId, ...ids]) {
      this.show(`<p class="career__wait" role="status">Gegner werden vermessen …</p>`, "wait");
      await new Promise((r) => setTimeout(r, 20));
      if (visit !== this.visit) return;
      indexOf(id, type);
    }
    if (e.rival) cachedBotRun(e.rival.carId, "drag", e.rival.shiftShare);
    else for (const o of opponentsFor(car.carId, e.id)) cachedBotRun(o.carId, type, Math.round(o.driver.shiftShare * 200) / 200);
  }

  private async drive(kind: DriveKind, e?: RaceEvent) {
    const c = this.c!;
    const car = activeCar(c);
    const lib = libOf(car);
    const visit = this.visit;
    if (e) await this.prepareField(e, visit);
    if (visit !== this.visit) return;
    if (e?.entry) this.pay(-e.entry);
    const route: Terrain = kind === "job" ? JOB1.route : kind === "station" ? "flat" : "static";
    const host = document.createElement("div");
    host.className = "career__drive";
    this.show("", "drive");
    this.body.append(host);
    this.restoreSandbox = sandboxSnapshot();
    setPendingSetup({ kind: "car", vehicleId: lib.id, engineId: lib.engineId, route });
    const app = mountApp(host);
    addEventListener("pagehide", this.onPageHide);
    this.app = app;
    const d = app.drivetrain;
    d.tank.setLevel(car.fuelL);
    if (car.stage > 0) app.setTuningStage(car.stage);
    const fuel0 = car.fuelL;
    // the header's Menü leads back to the garage: the drive is aborted, nothing is paid
    const menu = host.querySelector<HTMLAnchorElement>(".cell__menu");
    if (menu) {
      // as short as "Menü": the header fits 360 px as in the sandbox
      menu.textContent = "Ende";
      menu.setAttribute("aria-label", "Aufgeben, zurück zur Werkstatt");
      menu.href = "#career";
      menu.addEventListener("click", (ev) => {
        ev.preventDefault();
        finish(true);
      });
    }
    const hud = document.createElement("div");
    hud.className = "rhud";
    hud.innerHTML = `<span class="rhud__tree" aria-hidden="true"><i></i><i></i><i></i><i class="g"></i><i class="r"></i></span><b class="rhud__main num" data-h="main">–</b><span class="rhud__sub" data-h="sub" role="status"></span>`;
    app.addToHeader(hud);
    const lights = [...hud.querySelectorAll<HTMLElement>(".rhud__tree i")];
    const main = hud.querySelector<HTMLElement>("[data-h=main]")!;
    const sub = hud.querySelector<HTMLElement>("[data-h=sub]")!;
    const race = kind === "drag" || kind === "vmax";
    hud.querySelector<HTMLElement>(".rhud__tree")!.hidden = !race;
    // the run: wear from the simulation, energies for clutch and brakes
    const w: RunWear = { km: 0, engineWear: 0, tyreWear: 0, clutchMJ: 0, brakeMJ: 0 };
    const mass = d.vehicle.massKg;
    let prevV = 0;
    let prevPos = 0;
    let pos0 = 0;
    let tree = -1;
    let t = 0;
    let vmax = 0;
    let done = false;
    let target = kind === "job" ? JOB1.distM : STATION_M;
    const timer = new DragTimer(kind === "drag" ? QUARTER_M : VMAX_DIST_M);
    let moving = -1;
    sub.textContent = race ? "Zündung, Starter, 1. Gang: dann geht die Ampel an." : kind === "station" ? "Fahr zur Tankstelle und halte an der Zapfsäule." : "Fahr zum Kunden und halte dort an.";
    app.race = {
      hold: race,
      onFrame: ({ dt, s, brake, pedal }) => {
        if (done) return;
        const ds = d.state;
        const v = ds.speedKmh / 3.6;
        const pos = ds.positionM ?? 0;
        // distance driven, also backwards (reverse gear, #126)
        w.km += Math.abs(pos - prevPos) / 1000;
        prevPos = pos;
        // brakes: kinetic energy taken out while braking; clutch: slip power T·ω·(1 − engagement) [S]
        if (brake > 0 && v < prevV) w.brakeMJ += (0.5 * mass * (prevV * prevV - v * v)) / 1e6;
        if (s.running && ds.gear !== 0 && ds.clutch < 0.98) w.clutchMJ += (Math.max(0, s.torqueNm) * ((s.rpm * Math.PI) / 30) * (1 - ds.clutch) * dt) / 1e6;
        prevV = v;
        w.engineWear = Math.max(w.engineWear, s.wear);
        w.tyreWear = Math.min(1, (ds.tyreWear ?? 0) + (ds.tyreDamage ?? 0));
        w.engineDead = s.destroyed;
        if (race) {
          if (tree < 0) {
            // staged: engine running, a forward gear, foot off the gas; then the tree comes down
            if (s.running && ds.gear > 0 && pedal < 0.02) {
              tree = 0;
              pos0 = pos;
              // the hold is released with the first amber: from here the driver's own feet count
              app.race!.hold = false;
            } else if (s.running && ds.gear > 0) sub.textContent = "Gas weg. Erst bei Grün!";
            return;
          }
          tree += dt;
          t = tree - 1.5;
          const r = timer.feed(t, pos - pos0);
          // Sportsman tree: three ambers 0,5 s apart, then green (NHRA Rulebook, "Christmas tree"); on the gas or
          // rolling before green is a red light: disqualified (NHRA: leaving before green = red light)
          if (t < 0 && (pedal > 0.05 || pos - pos0 > ROLLOUT_M)) {
            lights.at(-1)!.classList.add("on");
            redLight(t);
            return;
          }
          lights.slice(0, 4).forEach((l, k) => l.classList.toggle("on", tree >= k * 0.5));
          if (t < 0) {
            sub.textContent = "Achtung …";
            return;
          }
          vmax = Math.max(vmax, ds.speedKmh);
          const run = pos - pos0;
          main.textContent = kind === "drag" ? sec(t) : `${fmt(ds.speedKmh)} km/h`;
          sub.textContent = kind === "drag" ? `${fmt(Math.max(0, QUARTER_M - run))} m bis zum Ziel` : `Spitze ${fmt(vmax)} km/h · ${fmt(Math.max(0, VMAX_DIST_M - run))} m`;
          if (kind === "drag" && r) end({ drag: r });
          else if (kind === "vmax" && run >= VMAX_DIST_M) end({ vmaxKmh: vmax });
          else if (t > 150) end({}, true);
          return;
        }
        if (moving < 0 && pos > 0.3) moving = 0;
        if (moving >= 0) moving += dt;
        t = Math.max(0, moving);
        // overshot the stop: back up with the reverse gear, or far past it once around the block
        if (pos > target + 300) {
          target += kind === "job" ? 600 : STATION_M;
          sub.textContent = "Vorbei. Einmal um den Block, gleich nochmal.";
        }
        const left = target - pos;
        main.textContent = kind === "job" ? `${fmt(t / 60, 0)}:${String(Math.floor(t % 60)).padStart(2, "0")}` : `${fmt(Math.max(0, left))} m`;
        if (Math.abs(left) < 150) sub.textContent = kind === "station" ? "Zapfsäule: anhalten!" : "Kunde: anhalten!";
        else if (kind === "job") sub.textContent = `${fmt(Math.max(0, left))} m bis zum Kunden · ${fmt(Math.max(0, fuel0 - d.tank.levelL), 2)} l`;
        if (atStop(pos, ds.speedKmh, target)) end({});
      },
    };
    const redLight = (early: number) => {
      done = true;
      app.race!.hold = true;
      main.textContent = "ROT";
      main.classList.add("is-red");
      sub.textContent = `Rotlicht: ${fmt(-early, 2)} s zu früh. Disqualifiziert.`;
      setTimeout(() => finish(false, { redLightS: early }), 1800);
    };
    const end = (o: Partial<DriveOutcome>, dnf = false) => {
      done = true;
      app.race!.hold = true;
      main.textContent = dnf ? "DNF" : kind === "drag" && o.drag ? sec(o.drag.etS) : main.textContent;
      sub.textContent = dnf ? "Nicht im Ziel" : race ? "Im Ziel!" : "Angekommen.";
      setTimeout(() => finish(false, o, dnf), race ? 1400 : 600);
    };
    const finish = (aborted: boolean, o: Partial<DriveOutcome> = {}, dnf = false) => {
      if (this.app !== app) return;
      done = true;
      const fuelUsedL = Math.max(0, fuel0 - d.tank.levelL);
      const old = { ...car.cond };
      car.cond = wearAfterRun(car.cond, w);
      car.km += w.km;
      car.fuelL = d.tank.levelL;
      this.stopDrive();
      this.save();
      const wearCost = PARTS.reduce((s, p) => s + repairCost(p, car.cond[p], lib) - repairCost(p, old[p], lib), 0);
      if (aborted) return this.hub();
      const out: DriveOutcome = { wear: w, fuelUsedL, timeS: t, ...o, aborted: dnf };
      if (kind === "station") return this.pump();
      if (kind === "job") return this.jobResult(out, wearCost);
      this.raceResult(e!, out, wearCost);
    };
  }

  // --- results --------------------------------------------------------------------------------------------------

  /** At the pump: hold the nozzle, litres and euros count up; stops when full or the money runs out. */
  private pump() {
    const c = this.c!;
    const car = activeCar(c);
    const lib = libOf(car);
    // electric car or plug-in hybrid (#108): the Ladesäule instead of the pump
    const ev = lib.setup.ev;
    if (ev && (!lib.setup.hybrid || lib.setup.hybrid.plugIn) && !lib.engineId) return this.chargeStation(car, ev);
    const cap = lib.setup.tankL ?? 50;
    const fuel = libraryConfig(lib.engineId).fuel === "diesel" ? "diesel" : "petrol";
    const price = getSettings().fuelPrice[fuel];
    this.show(`
      <section class="plate pump">
        <h2>Tankstelle</h2>
        <p class="pump__kind">${fuel === "diesel" ? "Diesel" : "Super E10"} · ${fmt(price, 2)} €/l</p>
        <div class="pump__display num"><span><b data-p="eur">0,00</b> €</span><span><b data-p="l">0,00</b> l</span></div>
        <meter class="pump__tank" min="0" max="${cap}" value="${car.fuelL}" data-p="tank"></meter>
        <button type="button" class="btn btn--primary pump__nozzle" data-act="nozzle">Zapfhahn halten</button>
        <button type="button" class="btn" data-act="pay">Bezahlen</button>
      </section>`, "pump");
    const q = (k: string) => this.body.querySelector<HTMLElement>(`[data-p=${k}]`)!;
    const nozzle = this.body.querySelector<HTMLButtonElement>("[data-act=nozzle]")!;
    let litres = 0;
    let flowing = false;
    let last = 0;
    // a car pump delivers ≈ 35–40 l/min (EU limit 50 l/min) [S]; shown 3× faster
    const flow = (now: number) => {
      if (!flowing) return;
      const dt = last ? (now - last) / 1000 : 0;
      last = now;
      const room = cap - car.fuelL - litres;
      const afford = (c.money - fuelCost(litres, price)) / price;
      const add = Math.max(0, Math.min(room, afford, (dt * 3 * 38) / 60));
      litres += add;
      q("l").textContent = fmt(litres, 2);
      q("eur").textContent = fmt(fuelCost(litres, price), 2);
      (q("tank") as HTMLMeterElement).value = car.fuelL + litres;
      if (room <= 0.01 || afford <= 0.01) {
        flowing = false;
        nozzle.textContent = room <= 0.01 ? "Voll! Klack." : "Geld reicht nicht weiter";
        nozzle.disabled = true;
        return;
      }
      requestAnimationFrame(flow);
    };
    const startFlow = () => {
      if (flowing || nozzle.disabled) return;
      flowing = true;
      last = 0;
      requestAnimationFrame(flow);
    };
    const stopFlow = () => (flowing = false);
    nozzle.addEventListener("pointerdown", startFlow);
    nozzle.addEventListener("keydown", (ev) => (ev.key === " " || ev.key === "Enter") && startFlow());
    for (const ev of ["pointerup", "pointerleave", "pointercancel", "keyup", "blur"]) nozzle.addEventListener(ev, stopFlow);
    this.on("[data-act=pay]", () => {
      stopFlow();
      car.fuelL = Math.min(cap, car.fuelL + litres);
      this.pay(-fuelCost(litres, price));
      if (car.fuelL >= cap * 0.9) this.complete("tank1", () => this.hub());
      else if (!this.c!.done.includes("tank1")) this.scene({ id: "half", lines: [["gerd", "Halb voll ist halb leer. Für die Saison brauchst du einen vollen Tank."]] }, () => this.hub());
      else this.hub();
    });
  }

  /** Ladesäule (#108): the sandbox's charging session (charge-panel.ts), paid from the career money. */
  private chargeStation(car: CareerCar, ev: EvConfig) {
    const c = this.c!;
    this.show(`<section class="plate pump"><h2>Ladesäule</h2><p class="pump__kind">Ladekurve wie im echten Auto: Ab 80 % wird es zäh.</p><div data-slot="charge"></div></section>`, "pump");
    const panel = new ChargePanel({ ev, soc: car.soc ?? 0.2, tempC: packTempOf(car), ambientC: CAREER_AMBIENT_C, budgetEur: Math.max(0, c.money) });
    this.body.querySelector("[data-slot=charge]")!.append(panel.el);
    requestAnimationFrame(() => panel.redraw());
    panel.onDone = (s) => {
      if (s) {
        car.soc = s.soc;
        car.batteryC = s.tempC;
        this.pay(-Math.round(s.costEur * 100) / 100);
      }
      if ((car.soc ?? 0) >= 0.8) this.complete("tank1", () => this.hub());
      else this.hub();
    };
  }

  private jobResult(o: DriveOutcome, wearCost: number) {
    const pay = jobPay(JOB1.pay, o.timeS, JOB1.limitS, o.fuelUsedL, JOB1.budgetL);
    settleSideJobs(this.c!, pay);
    this.pay(pay);
    this.show(`
      <section class="plate result">
        <h2>Geliefert</h2>
        <dl class="result__dl num">
          <div><dt>Zeit</dt><dd>${fmt(o.timeS / 60, 0)}:${String(Math.floor(o.timeS % 60)).padStart(2, "0")} min ${o.timeS <= JOB1.limitS ? "✔" : "(zu spät, −25 %)"}</dd></div>
          <div><dt>Sprit</dt><dd>${fmt(o.fuelUsedL, 2)} l ${o.fuelUsedL <= JOB1.budgetL ? "✔" : "(über Budget, −25 %)"}</dd></div>
          <div><dt>Lohn</dt><dd class="result__prize">+${eur(pay)}</dd></div>
          <div><dt>Verschleiß</dt><dd>${eur(wearCost)} Reparatur</dd></div>
        </dl>
        <button type="button" class="btn btn--primary" data-act="hub">Zur Werkstatt</button>
      </section>`, "result");
    this.on("[data-act=hub]", () => this.complete("job1", () => this.hub()));
  }

  private raceResult(e: RaceEvent, o: DriveOutcome, wearCost: number) {
    const c = this.c!;
    const car = activeCar(c);
    const type = e.type;
    const red = o.redLightS !== undefined;
    const finished = !o.aborted && !red && (type === "drag" ? !!o.drag : o.vmaxKmh !== undefined);
    const me: FieldEntry = {
      name: "Du", carName: libOf(car).name, player: true, drag: o.drag, vmaxKmh: o.vmaxKmh,
      score: !finished ? (type === "drag" ? 99 : 0) : type === "drag" ? dragScore(o.drag!, indexOf(car.carId, "drag")) : vmaxScore(o.vmaxKmh!, indexOf(car.carId, "vmax")),
    };
    let field: FieldEntry[];
    if (e.rival) {
      const r = cachedBotRun(e.rival.carId, "drag", e.rival.shiftShare).drag!;
      const drag = { ...r, reactionS: e.rival.reactionS + r.reactionS };
      field = [me, { name: e.rival.name, carName: "VW Golf 6 2.0 TDI", drag, score: dragScore(drag, indexOf(e.rival.carId, "drag")) }];
    } else field = [me, ...opponentEntries(car.carId, e.id, type)];
    const sorted = rank(field, type);
    const place = sorted.indexOf(me) + 1;
    const purse = purseOf(c, e);
    let prize = e.rival ? (place === 1 && finished ? purse : 0) : prizeFor(purse, place, field.length, e.entry, finished);
    let bet = 0;
    if (e.rival && c.bet) {
      const stake = maxBet(c, c.bet);
      bet = place === 1 && finished ? stake : -stake;
      c.bet = 0;
    }
    settleSideJobs(c, prize - e.entry);
    prize += bet;
    if (o.drag && finished) c.best.etS = Math.min(c.best.etS ?? 999, o.drag.etS);
    if (o.vmaxKmh && finished) c.best.vmaxKmh = Math.max(c.best.vmaxKmh ?? 0, o.vmaxKmh);
    this.pay(prize);
    const handicap = e.rival ? indexOf(e.rival.carId, "drag") - indexOf(car.carId, "drag") : 0;
    const row = (f: FieldEntry, k: number) => `<tr class="${f.player ? "is-me" : ""}"><td>${k + 1}.</td><td>${esc(f.name)}<small>${esc(f.carName)}</small></td>${
      type === "drag" ? `<td class="num">${f.player && red ? `<b class="is-red">${sec(o.redLightS!)}</b>` : f.drag ? sec(f.drag.reactionS) : "–"}</td><td class="num">${f.player && red ? "DQ" : f.drag ? sec(f.drag.etS) : "DNF"}</td><td class="num">${f.score < 90 ? `${f.score >= 0 ? "+" : "−"}${fmt(Math.abs(f.score), 2)}` : "–"}</td>`
        : `<td class="num">${f.vmaxKmh ? `${fmt(f.vmaxKmh)} km/h` : "DNF"}</td><td class="num">${fmt(f.score * 100, 1)} %</td>`}</tr>`;
    const head = type === "drag" ? "<th>Platz</th><th>Fahrer</th><th>RT</th><th>ET</th><th>Index</th>" : "<th>Platz</th><th>Fahrer</th><th>Vmax</th><th>Index</th>";
    this.show(`
      <section class="plate result">
        <h2>${e.title}: ${finished ? `Platz ${place} von ${field.length}` : red ? "Rotlicht, disqualifiziert" : "nicht im Ziel"}</h2>
        ${red ? `<p class="result__red" role="alert">Du warst ${fmt(-o.redLightS!, 2)} s vor Grün auf dem Gas oder unterwegs. Erst bei Grün losfahren.</p>` : ""}
        ${o.drag ? `<dl class="result__dl num">
          <div><dt>Reaktion</dt><dd>${sec(o.drag.reactionS)}</dd></div><div><dt>60 ft</dt><dd>${sec(o.drag.sixtyFtS)}</dd></div>
          <div><dt>ET</dt><dd>${sec(o.drag.etS)}</dd></div><div><dt>Trap</dt><dd>${fmt(o.drag.trapKmh, 1)} km/h</dd></div></dl>` : ""}
        ${e.rival ? `<p class="result__note">Vorgabe nach Index: Du startest ${fmt(handicap, 2)} s vor Dennis.</p>` : ""}
        <div class="result__scroll"><table class="result__tab"><thead><tr>${head}</tr></thead><tbody>${sorted.map(row).join("")}</tbody></table></div>
        <dl class="result__dl num">
          <div><dt>Preisgeld</dt><dd class="result__prize">${prize >= 0 ? "+" : "−"}${eur(Math.abs(prize))}${bet ? ` (Wette ${bet > 0 ? "+" : "−"}${eur(Math.abs(bet))})` : ""}</dd></div>
          ${e.entry ? `<div><dt>Startgeld</dt><dd>−${eur(e.entry)}</dd></div>` : ""}
          <div><dt>Verschleiß</dt><dd>${eur(wearCost)} Reparatur</dd></div>
        </dl>
        <p class="result__note">${type === "drag" ? "Index-Rennen: Reaktion plus ET minus der Bestzeit des eigenen Modells. Wer am weitesten darunter bleibt, gewinnt." : "Index: Anteil an der Höchstgeschwindigkeit des eigenen Modells."}</p>
        <button type="button" class="btn btn--primary" data-act="next">Weiter</button>
      </section>`, "result");
    this.on("[data-act=next]", () => {
      if (e.rival) {
        const won = finished && place === 1;
        if (won) this.complete("rival1", () => this.scene(SCENES.rivalWon!, () => this.hub()));
        else this.scene(SCENES.rivalLost!, () => this.hub());
      } else if (finished) this.complete(e.objective, () => this.hub());
      else this.hub();
    });
  }
}
