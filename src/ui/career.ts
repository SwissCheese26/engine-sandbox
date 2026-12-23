// Karriere (#42): the garage hub (car in the middle, doors to Rennen, Werkstatt, Tankstelle, Jobs, Autohaus), the
// story of chapters 1–5 as short dialogue scenes, and every money action as a drive: the App runs in race mode
// (App.race) with the car's condition acting on the physics (#191); timing and opponents come from
// src/data/career-race.ts, the economy and the story from src/data/career.ts.
import type { EvConfig, Terrain } from "../core/index.ts";
import {
  CHAPTERS, START_CARS, introScene, EVENTS, JOB1, PARTS, PART_LABEL, SCENES, STAGE_CHAPTER, STATION_M, TEST_DRIVE, WHO, activeCar, advanceChapter, applyChoice, atStop,
  buyCar, buyPrice, stopHint, raceToday, findTrip, keepTrip, clearTrip, resumePos, CAREER_FUEL_PRICE, carValue, chapterGoals, chapterOf, dealerStock, eventOpen, fuelCost, jobPay, jobsOpen, libOf, loadCareer, maxBet, newCareer,
  markIntroSeen, objectiveMet, openObjectives, packTempOf, pendingIntro, recordWin, physicsCondition, prizeFor, purseOf, repairAllCost, repairCost, repairDiscount, saveCareer, sceneFor,
  seasonDone, sellCar, sellPrice, settleSideJobs, sideJobAvailable, sideJobPay, stagePrice, stagePs, stockAsCar, wearAfterRun,
  type CareerCar, type CareerState, type Job, type Part, type RaceEvent, type RunWear, type Scene, type StockCar,
} from "../data/career.ts";
import {
  CORNER_TOLERANCE, DragTimer, ECO, HILL_CORNERS, HILL_DIST_M, HILL_ROUTE, QUARTER_M, ROLLOUT_M, VMAX_DIST_M, cornerLimitKmh,
  cornerPenalty, dragScore, ecoScore, entryOf, hillScore, indexOf, opponentEntries, opponentsFor, per100km, rank, vmaxScore,
  ecoKmhOf, type DragResult, type FieldEntry, type RaceType,
} from "../data/career-race.ts";
import { libraryConfig } from "../data/engine-library.ts";
import { STAGE_LABELS, type TuningStage } from "../data/tuning.ts";
import { libraryCar } from "../data/vehicle-library.ts";
import { mountApp, type App } from "./app.ts";
import { fmt } from "./format.ts";
import { ChargePanel } from "./charge-panel.ts";
import { setPendingSetup } from "./sandbox-setup.ts";
import { enterCareerScope } from "./game-storage.ts";
import {
  CAN_FEE_EUR, CAN_L, DIAG_FEE, DIAG_VALID_KM, TOW_EUR, VENUE, WARM_MIN, absMinute, PLACES, ROADS, SYMPTOMS, advanceClock, coupledRpm, diagnose, diagnosisValid, placeOf, symptomsOf, timeLabel, travelCost, vagueHint,
  weatherOf, worldEnvironment, ambientAt, type PlaceId, type SymptomId,
} from "../data/career-world.ts";

const eur = (v: number) => `${Math.round(v).toLocaleString("de-DE")} €`;
const sec = (v: number) => `${fmt(v, 2)} s`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type DriveKind = RaceType | "travel" | "job" | "test";

const mmss = (t: number) => `${fmt(Math.floor(t / 60), 0)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const TYPE_SUB: Record<RaceType, string> = { drag: "Viertelmeile", vmax: "Vmax", hill: "Bergrennen", efficiency: "Effizienz" };

interface DriveOutcome {
  wear: RunWear;
  fuelUsedL: number;
  timeS: number;
  drag?: DragResult;
  vmaxKmh?: number;
  aborted?: boolean;
  /** Red light: left (or on the gas) this long before green, s (negative). */
  redLightS?: number;
  /** Hill climb: corner penalties, s, and the corners missed. */
  penaltyS?: number;
  missed?: string[];
  /** Test drive: 0–100 km/h, s. */
  t100S?: number | null;
  /** Largest brake loss to fade in this drive, 0 … 1. */
  fade?: number;
  /** Efficiency: fuel from the start of the run to the finish, l. */
  fuelRunL?: number;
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
    if (this.c && pendingIntro(this.c)) this.intro(() => this.hub());
  }

  /** The new chapter's unlocks and intro scene, once. */
  private intro(then: () => void) {
    const c = this.c!;
    const id = pendingIntro(c);
    if (!id) return then();
    markIntroSeen(c);
    this.save();
    const nx = chapterOf(c);
    this.scene({ id: "unlock", lines: [["gerd", `Kapitel ${nx.n}: ${nx.title}. ${unlockText(c)}`]] }, () => this.scene(SCENES[id]!, then));
  }

  leave() {
    // a drive still waiting for its opponents must not start once the player has left
    this.visit++;
    // a drive or a refuel left half-way keeps its progress (#199)
    this.keepProgress?.();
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

  /** New career (#199): pick one of Heinz' three beaters. */
  private start() {
    this.moneyEl.textContent = "";
    const cards = START_CARS.map((s) => {
      const lib = libraryCar(s.carId);
      const drive = lib.setup.vehicle.driveLayout === "rwd" ? "Heckantrieb" : lib.setup.vehicle.driveLayout === "awd" ? "Allrad" : "Frontantrieb";
      return `<li class="plate startcar">
        <h3>${esc(lib.name)}</h3>
        <p class="num">${fmt(s.km)} km · ${drive} · Motor ${s.cond.engine}&nbsp;%, Kupplung ${s.cond.clutch}&nbsp;%, Reifen ${s.cond.tyres}&nbsp;%, Bremsen ${s.cond.brakes}&nbsp;%</p>
        <p class="startcar__pro">+ ${esc(s.pro)}</p><p class="startcar__con">− ${esc(s.con)}</p>
        <button type="button" class="btn btn--primary" data-start="${s.id}">Den nehme ich</button>
      </li>`;
    }).join("");
    this.show(`
      <section class="plate career__intro">
        <h2>Karriere</h2>
        <p>Dein Onkel hat dir seine Werkstatt vererbt. Auf dem Hof stehen drei alte Autos, eins darfst du behalten. Fahr Rennen, verdien Geld, schlag die Nightline-Crew.</p>
      </section>
      <ul class="evs startcars">${cards}</ul>`, "start");
    this.on("[data-start]", (b) => this.newCareer(b.dataset.start!));
  }

  private newCareer(startId: string) {
    this.c = newCareer(startId);
    this.save();
    this.setMoney(this.c.money, false);
    this.hub();
    this.scene(introScene(this.c));
  }

  private hub() {
    const c = this.c!;
    const car = activeCar(c);
    const lib = libOf(car);
    const tank = lib.setup.tankL ?? 50;
    const next = openObjectives(c)[0];
    const goals = chapterGoals(c);
    const ch = chapterOf(c);
    const disc = repairDiscount(c);
    // exact wear only after a diagnosis (review #201); before it, what was felt or seen
    const known = diagnosisValid(car);
    const bars = known
      ? PARTS.map((p) => `<li><span>${PART_LABEL[p]}</span><meter min="0" max="100" low="40" high="70" optimum="100" value="${car.cond[p]}"></meter><b class="num">${fmt(car.cond[p])} %</b></li>`).join("")
      : PARTS.map((p) => `<li class="garage__guess"><span>${PART_LABEL[p]}</span><small>${esc(vagueHint(p, car.cond[p], car.felt ?? []) ?? "nichts aufgefallen")}</small></li>`).join("");
    const door = (act: string, title: string, sub: string, hot = false) =>
      `<button type="button" class="gdoor${hot ? " is-hot" : ""}" data-act="${act}"><span class="gdoor__title">${title}</span><span class="gdoor__sub">${sub}</span></button>`;
    const raceIds = EVENTS.map((e) => e.objective);
    const hot = (door: string) =>
      !!next && (door === "races" ? raceIds.includes(next.id) : door === "station" ? next.id === "tank1" : door === "jobs" ? next.id.startsWith("job") : door === "dealer" && next.id === "test2");
    const types = [...new Set(EVENTS.filter((e) => eventOpen(c, e)).map((e) => TYPE_SUB[e.type]))].join(", ");
    const bill = next?.cost;
    this.show(`
      <section class="garage">
        ${this.worldStrip()}
        <div class="garage__car" data-c="car">
          <h2 class="garage__name">${esc(lib.name)}</h2>
          <p class="garage__meta num">${fmt(car.km)} km · ${STAGE_LABELS[car.stage]} · Wert ${eur(carValue(car))}</p>
          <p class="garage__tank"><span>Tank</span><meter min="0" max="${tank}" low="${tank * 0.15}" optimum="${tank}" value="${car.fuelL}"></meter><b class="num" data-c="fuel">${fmt(car.fuelL, 1)} l</b></p>
          <ul class="garage__cond">${bars}</ul>
        </div>
        <div class="garage__doors">
          ${door("races", "Rennen", types || "Viertelmeile, Vmax, Duell", hot("races"))}
          ${door("shop", "Werkstatt", diagnosisValid(car) ? `Reparatur ${eur(repairAllCost(car, disc))}, Tuning` : `Diagnose ${eur(DIAG_FEE)}, Tuning`)}
          ${door("station", "Tankstelle", c.at === "tanke" ? "Du stehst an der Zapfsäule" : findTrip(c, "travel", "tanke") ? `unterwegs, noch ${fmt(Math.max(0, (travelCost(c.at, "tanke", 6)?.distM ?? STATION_M) - findTrip(c, "travel", "tanke")!.posM) / 1000, 1)} km` : `${fmt((travelCost(c.at, "tanke", 6)?.distM ?? STATION_M) / 1000, 1)} km bis hin`, hot("station"))}
          ${door("jobs", "Jobs", jobsOpen(c).length > 1 ? "Lieferfahrten, Alm" : "Lieferfahrten", hot("jobs"))}
          ${door("dealer", "Autohaus", `Kemper: ${dealerStock(c).length} Autos, Probefahrt`, hot("dealer"))}
        </div>
        ${this.mapHtml()}
        <section class="plate chapter">
          <h3>Kapitel ${ch.n}: ${ch.title}</h3>
          <p class="chapter__next">${next ? `Nächstes Ziel: <b>${next.title}</b>` : seasonDone(c) ? "Saison gewonnen! Freies Spiel: Rennen, Jobs und Autohaus bleiben offen." : "Kapitel geschafft."}</p>
          ${bill ? `<p><button type="button" class="btn btn--primary" data-act="bill" ${c.money < bill ? "disabled" : ""}>Bank: ${eur(bill)} überweisen</button>${c.money < bill ? ` <small>Es fehlen ${eur(bill - c.money)}. Fahr Rennen oder Jobs.</small>` : ""}</p>` : ""}
          <ul class="chapter__goals">${goals.map((g) => `<li class="${g.done ? "is-done" : ""}"><span>${g.done ? "✔" : "○"} ${g.label}</span><small>${g.progress}</small></li>`).join("")}</ul>
        </section>
        <div class="garage__foot">
          ${sideJobAvailable(c) ? `<button type="button" class="btn" data-act="side">Nebenjob bei Gerd (+${eur(sideJobPay(c))})</button>` : ""}
          ${this.rescueHtml()}
          <button type="button" class="btn btn--small" data-act="sleep">${c.at === "werkstatt" ? "Feierabend: nächster Tag" : "Heim zur Werkstatt (Feierabend)"}</button>
          <button type="button" class="btn btn--small" data-act="reset">Neue Karriere</button>
        </div>
      </section>`, "hub");
    this.on("[data-act=races]", () => this.races());
    // going somewhere means driving there (review #201)
    this.on("[data-act=shop]", () => (c.at === "werkstatt" ? this.shop() : this.travel("werkstatt", () => this.shop())));
    // at the pump already (a refuel left half-way, #199): straight on with it; else the trip over the map
    this.on("[data-act=station]", () => (c.at === "tanke" ? this.pump() : this.travel("tanke")));
    this.wireMap();
    this.wireRescue();
    this.on("[data-act=sleep]", () => {
      // home first: the night is spent at the workshop
      if (c.at !== "werkstatt") return this.travel("werkstatt");
      c.world.day++;
      c.world.minute = 8 * 60;
      c.at = "werkstatt";
      this.save();
      const w = weatherOf(c.world.seed, c.world.day);
      this.scene({ id: "day", lines: [["gerd", `Morgen, Tag ${c.world.day}. ${w.label}, ${fmt(w.highC)} °C am Nachmittag. ${w.kind === "wet" ? "Nasse Straße: früher bremsen." : w.kind === "cold" ? "Kalte Reifen haben erst mal wenig Grip." : w.kind === "warm" ? "Heiß heute, die Luft ist dünn: der Motor hat weniger Kraft." : "Gutes Wetter zum Fahren."}`]] }, () => this.hub());
    });
    this.on("[data-act=jobs]", () => this.jobs());
    this.on("[data-act=dealer]", () => (c.at === "kemper" ? this.dealer() : this.travel("kemper")));
    this.on("[data-act=bill]", () => {
      if (!next?.cost || c.money < next.cost) return;
      this.pay(-next.cost);
      this.complete(next.id, () => this.hub());
    });
    this.on("[data-act=side]", () => {
      const first = c.sideJobs === 0;
      this.pay(sideJobPay(c));
      c.sideJobs++;
      this.save();
      this.scene({ id: "side", lines: [["gerd", first ? "Danke fürs Sortieren. Hier, für den Sprit." : "Schon wieder? Mehr als Kleingeld ist heute nicht drin. Fahr lieber einen Auftrag."]] }, () => this.hub());
    });
    this.on("[data-act=reset]", () => {
      if (confirm("Neue Karriere beginnen? Der jetzige Spielstand geht verloren.")) this.start();
    });
  }

  /** Day, time and weather of the career world (#199): they run by themselves and can't be set. */
  private worldStrip(): string {
    const w = this.c!.world;
    const wx = weatherOf(w.seed, w.day);
    const now = ambientAt(wx, w.minute);
    return `<p class="world" data-c="world" role="status"><b>Tag ${w.day}</b><span>${timeLabel(w.minute)}</span><span class="world__wx world__wx--${wx.kind}">${wx.label}</span><span class="num">${fmt(now)} °C</span></p>`;
  }

  /** Small town map (#199): places and roads as SVG, "Du bist hier", tap a place to drive there. */
  private mapHtml(): string {
    const c = this.c!;
    const roads = ROADS.map((r) => {
      const a = placeOf(r.a)!;
      const b = placeOf(r.b)!;
      return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="tmap__road"/>`;
    }).join("");
    const pins = PLACES.map((p) => {
      const here = p.id === c.at;
      return `<g class="tmap__pin${here ? " is-here" : ""}" transform="translate(${p.x} ${p.y})"><circle r="${here ? 3.4 : 2.6}"/>${here ? `<circle r="5.5" class="tmap__halo"/>` : ""}</g>
        <text x="${p.label[0]}" y="${p.label[1]}" class="tmap__label" text-anchor="${p.label[2]}">${esc(p.name)}</text>`;
    }).join("");
    const list = PLACES.map((p) => {
      const cost = travelCost(c.at, p.id, 6);
      const here = p.id === c.at;
      return `<li><button type="button" class="btn btn--small tmap__go" data-go="${p.id}" ${here ? 'aria-current="location"' : ""}>
        <span>${esc(p.name)}</span><small>${here ? "Du bist hier" : `${fmt((cost?.distM ?? 0) / 1000, 1)} km · ${p.what}`}</small></button></li>`;
    }).join("");
    return `<section class="plate tmap" aria-label="Ortskarte Heimbach">
      <h3>Heimbach</h3>
      <svg class="tmap__svg" viewBox="0 0 100 70" role="img" aria-label="Karte: ${esc(placeOf(c.at)!.name)}, Du bist hier">${roads}${pins}</svg>
      <ul class="tmap__list">${list}</ul>
    </section>`;
  }

  private wireMap() {
    this.on("[data-go]", (b) => {
      const id = b.dataset.go as PlaceId;
      if (id === this.c!.at) return this.arrive(id);
      this.travel(id);
    });
  }

  /** A trip over the map: a short drive on the road's route that costs fuel and time and can show symptoms. */
  private travel(to: PlaceId, then?: () => void) {
    const c = this.c!;
    const car = activeCar(c);
    const lib = libOf(car);
    const ev = !!lib.setup.ev && !lib.engineId;
    if (!ev && car.fuelL < 0.3 && to !== "tanke") return this.scene({ id: "nofuel", lines: [["gerd", "Mit leerem Tank kommst du nicht weit. Erst zur Tankstelle."]] });
    if (car.cond.engine <= 0) return this.scene({ id: "dead", lines: [["gerd", "Der Motor ist hin. Lass dich abschleppen, dann machen wir ihn in der Werkstatt."]] });
    this.afterArrive = then ?? null;
    void this.drive("travel", { to });
  }

  /** What to do once a trip arrives (start the race or job it was for); dropped when the trip is left half-way. */
  private afterArrive: (() => void) | null = null;

  /** A race under the day's weather (review #201): wet road for the player, the opponents and the index alike. */
  private today(e: RaceEvent): RaceEvent {
    return raceToday(e, this.c!.world);
  }

  /** Stranded (review #201): a fuel can for an empty tank, a tow for an empty battery or a dead engine. */
  private rescueHtml(): string {
    const c = this.c!;
    const car = activeCar(c);
    const lib = libOf(car);
    const ev = !!lib.setup.ev && !lib.engineId;
    if (car.cond.engine <= 0 && c.at !== "werkstatt") return `<button type="button" class="btn" data-act="tow" data-to="werkstatt">Abschleppen zur Werkstatt (${eur(TOW_EUR)})</button>`;
    if (ev && (car.soc ?? 1) < 0.03 && c.at !== "tanke") return `<button type="button" class="btn" data-act="tow" data-to="tanke">Abschleppen zur Ladesäule (${eur(TOW_EUR)})</button>`;
    if (!ev && car.fuelL < 0.5 && c.at !== "tanke") return `<button type="button" class="btn" data-act="can">Reservekanister: ${fmt(CAN_L)} l für ${eur(this.canPrice())}</button>`;
    return "";
  }

  private canPrice(): number {
    const lib = libOf(activeCar(this.c!));
    return Math.round(CAN_L * CAREER_FUEL_PRICE[libraryConfig(lib.engineId).fuel === "diesel" ? "diesel" : "petrol"] + CAN_FEE_EUR);
  }

  private wireRescue() {
    const c = this.c!;
    this.on("[data-act=can]", () => {
      const car = activeCar(c);
      const price = this.canPrice();
      if (c.money < price) return this.scene({ id: "broke", lines: [["gerd", "Für den Kanister reicht es nicht. Hilf mir beim Sortieren, dann sehen wir weiter."]] });
      car.fuelL = Math.min(libOf(car).setup.tankL ?? 50, car.fuelL + CAN_L);
      this.pay(-price);
      this.scene({ id: "can", lines: [["gerd", "Fünf Liter aus dem Kanister. Das reicht bis zur Tankstelle, nicht bis zum Finale."]] }, () => this.hub());
    });
    this.on("[data-act=tow]", (b) => {
      if (c.money < TOW_EUR) return this.scene({ id: "broke", lines: [["gerd", "Der Abschlepper will Bares. Hilf mir erst beim Sortieren."]] });
      c.at = b.dataset.to as PlaceId;
      advanceClock(c.world, 60);
      this.pay(-TOW_EUR);
      this.scene({ id: "tow", lines: [["gerd", "Der Abschleppwagen hat dich gebracht. Teuer, aber besser als schieben."]] }, () => this.arrive(c.at));
    });
  }

  /** Arrived at a place: its screen. */
  private arrive(to: PlaceId) {
    if (to === "tanke") return this.pump();
    if (to === "kemper") return this.dealer();
    if (to === "kunde") return this.jobs();
    if (to === "flugplatz" || to === "pass" || to === "huegel") return this.races();
    this.hub();
  }

  private back(): string {
    return `<button type="button" class="btn btn--small career__back" data-act="hub">Zur Werkstatt</button>`;
  }

  private races() {
    const c = this.c!;
    const car = activeCar(c);
    const lockText = (e: RaceEvent) => {
      if ((e.chapter ?? 1) > c.chapter) return `ab Kapitel ${e.chapter}`;
      const after = CHAPTERS.flatMap((ch) => ch.objectives).find((o) => o.id === e.objective)?.after;
      return after ? `erst: ${CHAPTERS.flatMap((ch) => ch.objectives).find((o) => o.id === after)?.title}` : "erst den ersten Lieferauftrag fahren";
    };
    // locked events of later chapters stay hidden (no spoilers), the next chapter's teaser shows
    const rows = EVENTS.filter((e) => (e.chapter ?? 1) <= c.chapter + 1).map((e) => {
      const open = eventOpen(c, e);
      const done = e.objective && c.done.includes(e.objective);
      return `<li class="plate ev${open ? "" : " is-locked"}">
        <h3>${e.title}${done ? " ✔" : ""}</h3><p>${TYPE_SUB[e.type]} · ${e.where}</p>
        <p class="num">Preisgeld bis ${eur(purseOf(c, e))}${e.entry ? ` · Startgeld ${eur(e.entry)}` : ""}</p>
        ${open ? `<button type="button" class="btn btn--primary" data-ev="${e.id}">${c.at === VENUE[e.type] ? "Starten" : `Hinfahren und starten (${fmt((travelCost(c.at, VENUE[e.type], 6)?.distM ?? 0) / 1000, 1)} km)`}</button>` : `<p class="ev__lock">Gesperrt: ${lockText(e)}</p>`}
      </li>`;
    }).join("");
    this.show(`${this.back()}<h2 class="career__h">Rennen</h2><ul class="evs">${rows}</ul>`, "races");
    this.on("[data-act=hub]", () => this.hub());
    this.on("[data-ev]", (b) => {
      const e = EVENTS.find((x) => x.id === b.dataset.ev)!;
      if (car.fuelL < 0.3) return this.scene({ id: "nofuel", lines: [["gerd", "Mit leerem Tank kommst du nicht mal an die Startlinie. Erst tanken."]] });
      if (car.cond.engine <= 0) return this.scene({ id: "dead", lines: [["gerd", "Der Motor ist hin. Ab in die Werkstatt."]] });
      if (c.money < e.entry) return this.scene({ id: "broke", lines: [["gerd", "Das Startgeld hast du nicht. Fahr einen Job oder hilf mir beim Sortieren."]] });
      // the race runs on the day's weather for everyone: a wet day makes it a wet race for the opponents and the
      // index too (review #201); the rain qualifying of chapter 5 stays wet
      const go = () => void this.drive(e.type, { e: this.today(e) });
      if (c.at !== VENUE[e.type]) return this.travel(VENUE[e.type], go);
      go();
    });
  }

  private jobs() {
    const c = this.c!;
    const rows = jobsOpen(c).map((j) => {
      const first = !c.done.includes(j.id);
      return `<section class="plate ev"><h3>${j.title}</h3>
        <p>${j === JOB1 ? `${fmt(j.distM / 1000)} km durchs Mittelgebirge. Beim Kunden anhalten.` : `${fmt(j.distM / 1000)} km bergab, 8 % Gefälle. Unten beim Käser anhalten. Schone die Bremsen.`}</p>
        <p class="num">Zeit bis ${mmss(j.limitS)} min · Sprit bis ${fmt(j.budgetL, 1)} l · Lohn ${eur(j.pay)}</p>
        <p>${first ? "Auftrag für das Kapitel." : "Wiederholbar: Es gibt immer was zu liefern."}</p>
        <button type="button" class="btn btn--primary" data-job="${j.id}">${c.at !== "kunde" && !findTrip(c, "job", j.id) ? "Zum Sägewerk und los" : findTrip(c, "job", j.id) ? `Weiterfahren (noch ${fmt(Math.max(0, j.distM - resumePos(findTrip(c, "job", j.id)!.posM, j.distM)))} m)` : "Losfahren"}</button>
      </section>`;
    }).join("");
    this.show(`${this.back()}<h2 class="career__h">Jobs</h2>${rows}`, "jobs");
    this.on("[data-act=hub]", () => this.hub());
    this.on("[data-job]", (b) => {
      if (activeCar(c).fuelL < 0.3) return this.scene({ id: "nofuel", lines: [["gerd", "Erst tanken, sonst schiebst du."]] });
      const go = () => void this.drive("job", { job: jobsOpen(c).find((j) => j.id === b.dataset.job)! });
      // the goods are picked up at the sawmill
      if (c.at !== "kunde") return this.travel("kunde", go);
      go();
    });
  }

  /** Autohaus Kemper: used cars by chapter with a test drive, and the player's own cars (drive, sell). */
  private dealer() {
    const c = this.c!;
    const stock = dealerStock(c).map((s) => {
      const lib = libraryCar(s.carId);
      const price = buyPrice(s);
      return `<li class="plate ev">
        <h3>${esc(lib.name)}</h3>
        <p class="num">${lib.years} · ${fmt(s.km)} km · Motor ${s.cond.engine}&nbsp;%, Kupplung ${s.cond.clutch}&nbsp;%, Reifen ${s.cond.tyres}&nbsp;%, Bremsen ${s.cond.brakes}&nbsp;%</p>
        <p class="num"><b>${eur(price)}</b></p>
        <p class="dealer__btns"><button type="button" class="btn" data-test="${s.id}">Probefahrt</button>
        <button type="button" class="btn btn--primary" data-buy="${s.id}" ${c.money < price ? "disabled" : ""}>Kaufen</button></p>
      </li>`;
    }).join("");
    const mine = c.cars.map((car) => `<li><span>${esc(libOf(car).name)} <small class="num">${fmt(car.km)} km</small></span>
      <span>${car.uid === c.active ? "<b>fährst du</b>" : `<button type="button" class="btn btn--small" data-use="${car.uid}">Fahren</button>`}
      ${c.cars.length > 1 ? `<button type="button" class="btn btn--small" data-sell="${car.uid}">Verkaufen ${eur(sellPrice(car))}</button>` : ""}</span></li>`).join("");
    this.show(`${this.back()}<h2 class="career__h">Autohaus Kemper</h2>
      <section class="plate shop"><h3>Deine Autos</h3><ul class="shop__list">${mine}</ul>
        <p class="shop__note">Kemper kauft zu 75 % vom Marktwert an und verkauft mit 20 % Aufschlag.</p></section>
      <ul class="evs">${stock || `<li class="plate ev"><p>Gerade nichts im Hof. Im nächsten Kapitel kommt Nachschub.</p></li>`}</ul>`, "dealer");
    this.on("[data-act=hub]", () => this.hub());
    this.on("[data-test]", (b) => void this.drive("test", { stock: dealerStock(c).find((s) => s.id === b.dataset.test)! }));
    this.on("[data-buy]", (b) => this.buy(dealerStock(c).find((s) => s.id === b.dataset.buy)!));
    this.on("[data-use]", (b) => {
      c.active = b.dataset.use!;
      this.save();
      this.dealer();
    });
    this.on("[data-sell]", (b) => {
      const car = c.cars.find((x) => x.uid === b.dataset.sell)!;
      if (!confirm(`${libOf(car).name} für ${eur(sellPrice(car))} an Kemper verkaufen?`)) return;
      const got = sellCar(c, car.uid);
      this.save();
      this.setMoney(c.money);
      if (got) this.dealer();
    });
  }

  private buy(s: StockCar | undefined) {
    const c = this.c!;
    if (!s || !buyCar(c, s)) return;
    this.save();
    this.setMoney(c.money);
    this.scene({ id: "bought", lines: [["kemper", "Glückwunsch! Schlüssel, Papiere, zehn Liter im Tank. Fahren Sie vorsichtig."], ["gerd", "Steht jetzt in der Werkstatt. Der Alte bleibt, bis du ihn verkaufst."]] }, () => this.hub());
  }

  private shop() {
    const c = this.c!;
    const car = activeCar(c);
    const lib = libOf(car);
    const disc = repairDiscount(c);
    // repair costs must be found out (#199): without a diagnosis only Gerd's guesses, with it every fault and its price
    const known = diagnosisValid(car);
    const faults = known ? diagnose(car.cond, (p) => repairCost(p, car.cond[p], lib, disc)) : [];
    const parts = known
      ? PARTS.map((p) => {
        const f = faults.find((x) => x.part === p);
        const cost = f ? f.partsEur + f.labourEur : 0;
        return `<li class="fault${f ? ` fault--${f.severity}` : ""}"><span>${PART_LABEL[p]} <b class="num">${fmt(car.cond[p])} %</b>${f ? `<small>${esc(f.text)} · Teile ${eur(f.partsEur)}, Arbeit ${eur(f.labourEur)}</small>` : ""}</span>
          <button type="button" class="btn btn--small" data-fix="${p}" ${cost === 0 || c.money < cost ? "disabled" : ""}>${cost === 0 ? "in Ordnung" : `Reparieren ${eur(cost)}`}</button></li>`;
      }).join("")
      : PARTS.map((p) => {
        const h = vagueHint(p, car.cond[p], car.felt ?? []);
        return `<li><span>${PART_LABEL[p]}</span><small class="shop__hint">${h ? esc(h) : "nichts aufgefallen"}</small></li>`;
      }).join("");
    const diagBtn = known ? `<p class="shop__note">Diagnose von ${fmt(car.diagKm!)} km, gilt noch ${fmt(Math.max(0, DIAG_VALID_KM - (car.km - car.diagKm!)))} km.</p>`
      : `<p><button type="button" class="btn btn--primary" data-act="diag" ${c.money < DIAG_FEE ? "disabled" : ""}>Diagnose ${eur(DIAG_FEE)}</button> <small>Gerd liest aus, fährt Probe und schaut von unten.</small></p>`;
    const stages = ([1, 2, 3] as const).map((s) => {
      const owned = car.stage >= s;
      const price = stagePrice(lib.engineId, s);
      const avail = c.chapter >= STAGE_CHAPTER[s];
      const can = avail && !owned && car.stage === s - 1 && c.money >= price;
      return `<li><span>${STAGE_LABELS[s]} <small>${s === 1 ? "Software" : s === 2 ? "Ansaugung, Abgas" : "Nocke, Verdichtung"}</small></span>
        <button type="button" class="btn btn--small" data-stage="${s}" ${can ? "" : "disabled"}>${owned ? "eingebaut" : avail ? `Kaufen ${eur(price)}` : `ab Kapitel ${STAGE_CHAPTER[s]}`}</button></li>`;
    }).join("");
    this.show(`${this.back()}<h2 class="career__h">Werkstatt</h2>
      <section class="plate shop"><h3>${known ? "Befund" : "Was ist mit dem Auto?"}${disc ? " (Prüfstand: −15 %)" : ""}</h3>${diagBtn}<ul class="shop__list">${parts}</ul></section>
      <section class="plate shop"><h3>Tuning (Werkbank)</h3><ul class="shop__list">${stages}</ul></section>
      <div class="dyno" data-c="dyno" hidden></div>`, "shop");
    this.on("[data-act=hub]", () => this.hub());
    this.on("[data-act=diag]", () => {
      if (c.money < DIAG_FEE) return;
      car.diagKm = car.km;
      this.pay(-DIAG_FEE);
      this.shop();
    });
    this.on("[data-fix]", (b) => {
      const p = b.dataset.fix as Part;
      const cost = repairCost(p, car.cond[p], lib, disc);
      if (c.money < cost || !diagnosisValid(car)) return;
      car.cond[p] = 100;
      // the part is new: what was felt from it is gone
      car.felt = (car.felt ?? []).filter((id) => SYMPTOMS[id as SymptomId]?.part !== p);
      this.pay(-cost);
      this.shop();
    });
    this.on("[data-stage]", (b) => {
      const s = Number(b.dataset.stage) as 1 | 2 | 3;
      const price = stagePrice(lib.engineId, s);
      if (c.money < price || car.stage !== s - 1 || c.chapter < STAGE_CHAPTER[s]) return;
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

  /** Short dialogue: one line at a time, choices at the end (bet, money, a flag for later). */
  private scene(s0: Scene, done?: () => void) {
    let s = this.c ? sceneFor(this.c, s0) : s0;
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
          if (this.c) {
            applyChoice(this.c, ch);
            this.save();
            if (ch.money) this.setMoney(this.c.money);
          }
          s = { id: `${s.id}-reply`, lines: [[ch.by ?? "dennis", ch.reply]] };
          i = 0;
          render();
        }),
      );
    };
    render();
    if (!d.open) d.showModal();
  }

  /** Marks an objective done and shows its scene; the chapter's last one (the rival) leads into the next chapter. */
  private complete(objective: string | undefined, then: () => void) {
    const c = this.c!;
    const o = chapterOf(c).objectives.find((x) => x.id === objective);
    if (!o || c.done.includes(o.id)) return then();
    c.done.push(o.id);
    this.save();
    if (o.scene) return this.scene(SCENES[o.scene]!, then);
    const ch = chapterOf(c);
    if (o.id !== ch.objectives.at(-1)!.id) return then();
    // the rival is beaten: the chapter's closing scene, then the next chapter's intro (new events, parts, stock)
    this.scene(SCENES[ch.won]!, () => {
      if (!advanceChapter(c)) return then();
      this.save();
      this.intro(then);
    });
  }

  // --- driving ------------------------------------------------------------------------------------------------

  private stopDrive() {
    this.app?.dispose();
    this.app = null;
    // after dispose: the App saves its trip and tank into the drive's own storage while it is taken down
    this.leaveScope?.();
    this.leaveScope = null;
    removeEventListener("pagehide", this.onPageHide);
  }

  private leaveScope: (() => void) | null = null;
  /** Saves the running drive's or refuel's progress when the player leaves mid-way (#199). */
  private keepProgress: (() => void) | null = null;
  private onPageHide = () => {
    this.keepProgress?.();
  };

  /** Measures the opponents once (same core, cached), a car per tick so the page stays responsive. */
  private async prepareField(e: RaceEvent, visit: number) {
    const car = activeCar(this.c!);
    const more = { distM: e.distM, surface: e.surface };
    const ids = e.rival ? [e.rival.carId] : opponentsFor(car.carId, e.id).map((o) => o.carId);
    const all = [car.carId, ...ids];
    for (let k = 0; k < all.length; k++) {
      this.show(`<p class="career__wait" role="status">Gegner werden vermessen … ${k + 1}/${all.length + (e.rival ? 1 : all.length - 1)}</p>`, "wait");
      await new Promise((r) => setTimeout(r, 20));
      if (visit !== this.visit) return;
      indexOf(all[k]!, e.type, e.distM, e.surface);
    }
    const runs = e.rival ? [() => entryOf(e.rival!.name, e.rival!.carId, e.rival!, e.type, more)]
      : opponentsFor(car.carId, e.id).map((o, k) => () => entryOf(o.driver.name, o.carId, { ...o.driver, ecoKmh: ecoKmhOf(e.id, k) }, e.type, more));
    for (let k = 0; k < runs.length; k++) {
      if (k) {
        this.show(`<p class="career__wait" role="status">Gegner fahren ihre Läufe … ${k + 1}/${runs.length}</p>`, "wait");
        await new Promise((r) => setTimeout(r, 20));
        if (visit !== this.visit) return;
      }
      runs[k]!();
    }
  }

  private async drive(kind: DriveKind, o: { e?: RaceEvent; job?: Job; stock?: StockCar; to?: PlaceId } = {}) {
    const c = this.c!;
    const { e, job, stock, to } = o;
    const from = c.at;
    const trip = kind === "travel" ? travelCost(from, to!, 6) : null;
    // a test drive takes the dealer's car as it is; it is not the player's and nothing of it is kept
    const car: CareerCar = stock ? stockAsCar(stock) : activeCar(c);
    const lib = libOf(car);
    const visit = this.visit;
    if (e) await this.prepareField(e, visit);
    if (visit !== this.visit) return;
    if (e?.entry) this.pay(-e.entry);
    // a station run or job left half-way goes on where it stopped (#199); any other drive leaves the pump
    const saved = kind === "travel" || kind === "job" ? findTrip(c, kind, kind === "job" ? job?.id : to) : undefined;
    // a trip saved from another place does not fit any more (review #201); a bit before the stop at the latest, so the
    // last metres are driven and braked again (review #200)
    const fits = saved && (saved.kind !== "travel" || saved.from === from);
    if (saved && !fits) clearTrip(c, kind as "travel", to);
    const resume = saved && fits ? { ...saved, posM: resumePos(saved.posM, kind === "job" ? job!.distM : trip?.distM ?? STATION_M) } : null;
    // races and jobs start and end at the workshop; a trip ends at its place
    // the engine is warm only after driving: within half an hour of the last drive (review #201)
    const warm = kind !== "test" && car.warmAt !== undefined && absMinute(c.world) - car.warmAt <= WARM_MIN;
    const route: Terrain = kind === "job" ? job!.route : kind === "travel" ? trip!.route : kind === "test" ? "flat" : kind === "hill" ? HILL_ROUTE : kind === "efficiency" ? ECO.route : "static";
    const host = document.createElement("div");
    host.className = "career__drive";
    host.dataset.kind = kind;
    this.show("", "drive");
    this.body.append(host);
    // the drive's App gets its own storage: no Sandbox setup (ratios, final drive, tyres …) reaches the career car (#199)
    this.leaveScope = enterCareerScope();
    setPendingSetup({ kind: "car", vehicleId: lib.id, engineId: lib.engineId, route });
    const app = mountApp(host);
    this.app = app;
    addEventListener("pagehide", this.onPageHide);
    // no free settings in the career (#199): only the bought parts change the car, the career fixes the realism
    app.lockForCareer("real", warm);
    const d = app.drivetrain;
    d.tank.setLevel(car.fuelL);
    if (car.stage > 0) app.setTuningStage(car.stage);
    // the car's wear acts on the physics (#191): a tired engine pulls less, a worn clutch slips, old tyres slide
    app.setCondition(physicsCondition(car.cond));
    // the world's weather and air temperature of this moment (#199); the wet qualifying of chapter 5 stays wet
    const env = worldEnvironment(c.world.seed, c.world.day, c.world.minute);
    d.setEnvironment({ ...env, ...(e?.surface ? { weather: e.surface } : {}) });
    // fuel and time of the part already driven count on (resumed drive)
    const fuel0 = car.fuelL + (resume?.fuelUsedL ?? 0);
    const start0 = resume?.posM ?? 0;
    let fuelStart = fuel0;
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
    // a timed start with the tree: drag, Vmax and the hill climb; the efficiency run starts when you roll
    const race = kind === "drag" || kind === "vmax" || kind === "hill";
    const distM = kind === "hill" ? (e?.distM ?? HILL_DIST_M) : kind === "efficiency" ? ECO.distM : kind === "test" ? TEST_DRIVE.distM : VMAX_DIST_M;
    const corners = kind === "hill" ? HILL_CORNERS.filter((k) => k.atM < distM) : [];
    hud.querySelector<HTMLElement>(".rhud__tree")!.hidden = !race;
    // the run: wear from the simulation, energies for clutch and brakes
    const w: RunWear = { km: 0, engineWear: 0, tyreWear: 0, clutchMJ: 0, brakeMJ: 0 };
    const mass = d.vehicle.massKg;
    let prevV = 0;
    let prevPos = start0;
    let placed = false;
    let pos0 = 0;
    let tree = -1;
    let t = 0;
    let vmax = 0;
    let done = false;
    let penaltyS = 0;
    let fade = 0;
    const missed: string[] = [];
    let flash = "";
    let flashT = 0;
    let target = kind === "job" ? job!.distM : trip?.distM ?? STATION_M;
    const placeName = to ? placeOf(to)!.name : "";
    // symptoms from the wear (#199): each once per drive, shown for a few seconds and remembered for Gerd
    const sym = document.createElement("span");
    sym.className = "rhud__sym";
    sym.setAttribute("role", "status");
    hud.append(sym);
    const felt = new Set<SymptomId>();
    let symT = 0;
    let symHold = 0;
    const timer = new DragTimer(kind === "drag" ? QUARTER_M : VMAX_DIST_M);
    let moving = -1;
    sub.textContent = race ? "Zündung, Starter, 1. Gang: dann geht die Ampel an."
      : kind === "travel" ? `Fahr zu: ${placeName} (${fmt(target / 1000, 1)} km) und halte dort an.`
      : kind === "efficiency" ? `Losfahren, wenn du bereit bist. ${fmt(ECO.distM / 1000)} km, Zeitlimit ${mmss(ECO.limitS)}.`
      : kind === "test" ? `Probefahrt: ${fmt(TEST_DRIVE.distM / 1000, 1)} km. Gib ruhig mal Gas.`
      : "Fahr zum Kunden und halte dort an.";
    app.race = {
      hold: race,
      onFrame: ({ dt, s, brake, pedal }) => {
        if (done) return;
        // a resumed drive starts where it was left; set on the first frame, after the App applied the car's engine
        // (that resets the drivetrain to the start of the route)
        if (resume && !placed) {
          placed = true;
          d.setPosition(resume.posM);
          return;
        }
        const ds = d.state;
        const v = ds.speedKmh / 3.6;
        const pos = ds.positionM ?? 0;
        // distance driven, also backwards (reverse gear, #126)
        w.km += Math.abs(pos - prevPos) / 1000;
        // hill climb: each corner checked once when passed, v ≤ √(μ·g·r) with 10 % tolerance
        for (const k of corners) {
          const at = pos0 + k.atM;
          if (prevPos < at && pos >= at) {
            const pen = cornerPenalty(ds.speedKmh, k.radiusM, ds.grip);
            if (pen) {
              penaltyS += pen;
              missed.push(k.name);
              flash = `${k.name} zu schnell: +${pen} s Strafe`;
              flashT = 2.5;
            }
          }
        }
        prevPos = pos;
        fade = Math.max(fade, ds.brakeLoss ?? 0);
        // symptoms: what a worn part does to this frame (career-world.ts); a full-load flare must last 0,4 s
        symT -= dt;
        if (symT <= 0) sym.textContent = "";
        if (kind !== "test") {
          const ratio = ds.gear > 0 ? d.gearbox.ratios[ds.gear - 1] ?? 0 : 0;
          const slipRpm = ratio ? s.rpm - coupledRpm(ds.speedKmh, d.vehicle.wheelRadiusM, ratio, ds.finalDrive) : 0;
          const now = symptomsOf({ cond: physicsCondition(car.cond), pedal, gear: ds.gear, kmh: ds.speedKmh, slipRpm, brakeLoss: ds.brakeLoss ?? 0 });
          symHold = now.length ? symHold + dt : 0;
          const fresh = now.find((x) => !felt.has(x));
          if (fresh && symHold > 0.4) {
            felt.add(fresh);
            sym.textContent = SYMPTOMS[fresh].text;
            symT = 3.5;
          }
        }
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
              prevPos = pos;
              // the hold is released with the first amber: from here the driver's own feet count
              app.race!.hold = false;
            } else if (s.running && ds.gear > 0) sub.textContent = "Gas weg. Erst bei Grün!";
            return;
          }
          tree += dt;
          t = tree - 1.5;
          const r = kind === "drag" ? timer.feed(t, pos - pos0) : null;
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
          if (kind === "hill") {
            const nx = corners.find((k) => k.atM > run);
            main.textContent = mmss(t + penaltyS) + (penaltyS ? "*" : "");
            flashT -= dt;
            sub.textContent = flashT > 0 ? flash : nx ? `${nx.name} in ${fmt(nx.atM - run)} m · max ${fmt(cornerLimitKmh(nx.radiusM, ds.grip) * CORNER_TOLERANCE)} km/h` : `Ziel in ${fmt(Math.max(0, distM - run))} m`;
            if (run >= distM) end({ timeS: t, penaltyS, missed });
          } else {
            main.textContent = kind === "drag" ? sec(t) : `${fmt(ds.speedKmh)} km/h`;
            sub.textContent = kind === "drag" ? `${fmt(Math.max(0, QUARTER_M - run))} m bis zum Ziel` : `Spitze ${fmt(vmax)} km/h · ${fmt(Math.max(0, VMAX_DIST_M - run))} m`;
            if (kind === "drag" && r) end({ drag: r });
            else if (kind === "vmax" && run >= VMAX_DIST_M) end({ vmaxKmh: vmax });
          }
          if (!done && t > (kind === "hill" ? 900 : 150)) end({}, true);
          return;
        }
        if (moving < 0 && pos > start0 + 0.3) {
          moving = 0;
          pos0 = kind === "efficiency" || kind === "test" ? pos : 0;
          fuelStart = d.tank.levelL;
        }
        if (moving >= 0) moving += dt;
        t = Math.max(0, moving) + (resume?.timeS ?? 0);
        if (kind === "efficiency" || kind === "test") {
          const run = moving < 0 ? 0 : pos - pos0;
          const used = Math.max(0, fuelStart - d.tank.levelL);
          vmax = Math.max(vmax, ds.speedKmh);
          main.textContent = kind === "efficiency" ? `${fmt(per100km(used, run / 1000), 1)} l` : `${fmt(ds.speedKmh)} km/h`;
          sub.textContent = kind === "efficiency"
            ? `${fmt(Math.max(0, distM - run))} m · ${t <= ECO.limitS ? `noch ${mmss(ECO.limitS - t)}` : `${mmss(t - ECO.limitS)} drüber`} · l/100 km`
            : `${fmt(Math.max(0, distM - run))} m · 0–100: ${ds.t0to100S ? sec(ds.t0to100S) : "–"}`;
          if (run >= distM) end({ timeS: t, vmaxKmh: vmax, t100S: ds.t0to100S, fuelRunL: used });
          return;
        }
        // overshot the stop: back up with the reverse gear, or far past it once around the block
        if (pos > target + 300) {
          target += kind === "job" ? 600 : 400;
          sub.textContent = "Vorbei. Einmal um den Block, gleich nochmal.";
        }
        const left = target - pos;
        main.textContent = kind === "job" ? mmss(t) : `${fmt(Math.max(0, left))} m`;
        if (kind === "travel" && left >= 150) sub.textContent = `${placeName}: noch ${fmt(left)} m`;
        // near the stop or past it: always how far, so a stop beside the door is never silent (#199)
        if (left < 150) sub.textContent = stopHint(pos, target, kind === "travel" ? (to === "tanke" ? "Zapfsäule" : placeName) : "Kunde");
        else if (kind === "job") sub.textContent = `${fmt(Math.max(0, left))} m bis zum Kunden · ${fmt(Math.max(0, fuel0 - d.tank.levelL), 2)} l${fade > 0.15 ? ` · Bremsen ${fmt(fade * 100)} % schwächer` : ""}`;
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
    const end = (out: Partial<DriveOutcome>, dnf = false) => {
      done = true;
      app.race!.hold = true;
      main.textContent = dnf ? "DNF" : kind === "drag" && out.drag ? sec(out.drag.etS) : main.textContent;
      sub.textContent = dnf ? "Nicht im Ziel" : race || kind === "efficiency" ? "Im Ziel!" : kind === "test" ? "Probefahrt zu Ende." : "Angekommen.";
      setTimeout(() => finish(false, out, dnf), race ? 1400 : 600);
    };
    // leaving the career or the page mid-drive keeps the progress like "Ende" (#199)
    this.keepProgress = () => finish(true, {}, false, true);
    const finish = (aborted: boolean, out: Partial<DriveOutcome> = {}, dnf = false, leaving = false) => {
      if (this.app !== app) return;
      this.keepProgress = null;
      done = true;
      const fuelUsedL = Math.max(0, fuel0 - d.tank.levelL);
      const res: DriveOutcome = { wear: w, fuelUsedL, timeS: t, fade, ...out, aborted: dnf };
      if (kind === "test") {
        // nothing of the dealer's car is kept, the player pays nothing
        this.stopDrive();
        return aborted ? this.dealer() : this.testResult(stock!, res);
      }
      const old = { ...car.cond };
      car.cond = wearAfterRun(car.cond, w);
      car.km += w.km;
      car.fuelL = d.tank.levelL;
      // a station run or job left half-way: where it got to, its time and fuel; arrived: done (#199)
      if (felt.size) car.felt = [...new Set([...(car.felt ?? []), ...felt])];
      // the clock runs on: the drive's time, and for races and jobs the way there and back (≈ 20 min)
      advanceClock(c.world, t / 60 + (kind === "travel" ? 0 : 5));
      car.warmAt = absMinute(c.world);
      if (kind === "travel" || kind === "job") {
        if (aborted) keepTrip(c, { kind, ...(job ? { jobId: job.id } : {}), ...(to ? { to, from } : {}), posM: resume && !placed ? resume.posM : Math.max(0, d.state.positionM ?? 0), timeS: t, fuelUsedL });
        else clearTrip(c, kind, kind === "job" ? job?.id : to);
      }
      // a trip left half-way: back at the start; arrived: at the place
      if (kind === "travel") c.at = aborted ? from : to!;
      // the race or job a trip was for runs only when the trip arrived
      const then = kind === "travel" ? this.afterArrive : null;
      if (kind === "travel") this.afterArrive = null;
      this.stopDrive();
      this.save();
      if (leaving) return;
      const wearCost = PARTS.reduce((s, p) => s + repairCost(p, car.cond[p], lib) - repairCost(p, old[p], lib), 0);
      if (aborted) return this.hub();
      if (kind === "travel") return then ? then() : this.arrive(to!);
      if (kind === "job") return this.jobResult(job!, res, wearCost);
      this.raceResult(e!, res, wearCost);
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
    if (ev && (!lib.setup.hybrid || lib.setup.hybrid.plugIn) && (car.soc !== undefined || !lib.engineId)) return this.chargeStation(car, ev);
    const cap = lib.setup.tankL ?? 50;
    const fuel = libraryConfig(lib.engineId).fuel === "diesel" ? "diesel" : "petrol";
    // the career's own prices, not the Sandbox setting (review #200)
    const price = CAREER_FUEL_PRICE[fuel];
    this.show(`
      <section class="plate pump">
        <h2>Tankstelle</h2>
        <p class="pump__kind">${fuel === "diesel" ? "Diesel" : "Super E10"} · ${fmt(price, 2)} €/l</p>
        <div class="pump__display num"><span><b data-p="eur">0,00</b> €</span><span><b data-p="l">0,00</b> l</span></div>
        <meter class="pump__tank" min="0" max="${cap}" value="${car.fuelL}" data-p="tank"></meter>
        <button type="button" class="btn btn--primary pump__nozzle" data-act="nozzle">Zapfhahn halten</button>
        <button type="button" class="btn" data-act="pay">Fertig, weiter</button>
        <p class="pump__note">Was im Tank ist, ist bezahlt: Du kannst jederzeit aufhören und später weitertanken.</p>
      </section>`, "pump");
    const q = (k: string) => this.body.querySelector<HTMLElement>(`[data-p=${k}]`)!;
    const nozzle = this.body.querySelector<HTMLButtonElement>("[data-act=nozzle]")!;
    let litres = 0;
    // litres already booked: each stop of the nozzle puts them in the tank and pays them (#199), so leaving the pump
    // (Menü, reload) keeps what was filled
    let booked = 0;
    const commit = () => {
      if (litres - booked < 1e-4) return;
      car.fuelL = Math.min(cap, car.fuelL + litres - booked);
      const bill = fuelCost(litres, price) - fuelCost(booked, price);
      booked = litres;
      this.pay(-bill);
    };
    this.keepProgress = () => {
      flowing = false;
      commit();
      this.keepProgress = null;
    };
    let flowing = false;
    let last = 0;
    // a car pump delivers ≈ 35–40 l/min (EU limit 50 l/min) [S]; shown 3× faster
    const flow = (now: number) => {
      if (!flowing) return;
      const dt = last ? (now - last) / 1000 : 0;
      last = now;
      const room = cap - car.fuelL - (litres - booked);
      const afford = (c.money - (fuelCost(litres, price) - fuelCost(booked, price))) / price;
      const add = Math.max(0, Math.min(room, afford, (dt * 3 * 38) / 60));
      litres += add;
      q("l").textContent = fmt(litres, 2);
      q("eur").textContent = fmt(fuelCost(litres, price), 2);
      (q("tank") as HTMLMeterElement).value = car.fuelL + litres - booked;
      if (room <= 0.01 || afford <= 0.01) {
        flowing = false;
        commit();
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
    const stopFlow = () => {
      flowing = false;
      commit();
    };
    nozzle.addEventListener("pointerdown", startFlow);
    nozzle.addEventListener("keydown", (ev) => (ev.key === " " || ev.key === "Enter") && startFlow());
    for (const ev of ["pointerup", "pointerleave", "pointercancel", "keyup", "blur"]) nozzle.addEventListener(ev, stopFlow);
    this.on("[data-act=pay]", () => {
      stopFlow();
      this.keepProgress = null;
      this.save();
      if (car.fuelL >= cap * 0.9) this.complete("tank1", () => this.hub());
      else if (!this.c!.done.includes("tank1")) this.scene({ id: "half", lines: [["gerd", "Halb voll ist halb leer. Für die Saison brauchst du einen vollen Tank."]] }, () => this.hub());
      else this.hub();
    });
  }

  /** Ladesäule (#108): the sandbox's charging session (charge-panel.ts), paid from the career money. */
  private chargeStation(car: CareerCar, ev: EvConfig) {
    const c = this.c!;
    this.show(`<section class="plate pump"><h2>Ladesäule</h2><p class="pump__kind">Ladekurve wie im echten Auto: Ab 80 % wird es zäh.</p><div data-slot="charge"></div></section>`, "pump");
    const panel = new ChargePanel({ ev, soc: car.soc ?? 0.2, tempC: packTempOf(car), ambientC: ambientAt(weatherOf(c.world.seed, c.world.day), c.world.minute), budgetEur: Math.max(0, c.money) });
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

  private jobResult(job: Job, o: DriveOutcome, wearCost: number) {
    const c = this.c!;
    const pay = jobPay(job.pay, o.timeS, job.limitS, o.fuelUsedL, job.budgetL);
    settleSideJobs(c, pay);
    if (job.id === "job4" && o.timeS <= job.limitS && !c.done.includes("job4ontime")) c.done.push("job4ontime");
    this.pay(pay);
    this.show(`
      <section class="plate result">
        <h2>Geliefert</h2>
        <dl class="result__dl num">
          <div><dt>Zeit</dt><dd>${mmss(o.timeS)} min ${o.timeS <= job.limitS ? "✔" : "(zu spät, −25 %)"}</dd></div>
          <div><dt>Sprit</dt><dd>${fmt(o.fuelUsedL, 2)} l ${o.fuelUsedL <= job.budgetL ? "✔" : "(über Budget, −25 %)"}</dd></div>
          <div><dt>Lohn</dt><dd class="result__prize">+${eur(pay)}</dd></div>
          <div><dt>Verschleiß</dt><dd>${eur(wearCost)} Reparatur</dd></div>
          ${(o.fade ?? 0) > 0.05 ? `<div><dt>Bremsen</dt><dd>bis ${fmt((o.fade ?? 0) * 100)} % schwächer</dd></div>` : ""}
        </dl>
        <button type="button" class="btn btn--primary" data-act="hub">Zur Werkstatt</button>
      </section>`, "result");
    this.on("[data-act=hub]", () => this.complete(job.id, () => this.hub()));
  }

  /** After the dealer's test drive: what the car did, and buy it or not. */
  private testResult(st: StockCar, o: DriveOutcome) {
    const c = this.c!;
    const lib = libraryCar(st.carId);
    const price = buyPrice(st);
    const hints = [st.cond.clutch < 50 ? "Kupplung rutscht unter Last" : "", st.cond.brakes < 50 ? "Bremsen schwach" : "", st.cond.tyres < 40 ? "Reifen am Ende" : "", st.cond.engine < 60 ? "Motor müde" : ""].filter(Boolean);
    this.show(`
      <section class="plate result">
        <h2>Probefahrt: ${esc(lib.name)}</h2>
        <dl class="result__dl num">
          <div><dt>0–100 km/h</dt><dd>${o.t100S ? sec(o.t100S) : "nicht gemessen"}</dd></div>
          <div><dt>Spitze</dt><dd>${fmt(o.vmaxKmh ?? 0)} km/h</dd></div>
          <div><dt>Preis</dt><dd class="result__prize">${eur(price)}</dd></div>
        </dl>
        <p><b>Kemper:</b> ${hints.length ? `Ehrlich gesagt: ${hints.join(", ")}. Dafür ist der Preis fair.` : "Gepflegt, Scheckheft, kein Rost. So einen kriegen Sie nicht wieder."}</p>
        <p class="dealer__btns"><button type="button" class="btn btn--primary" data-act="buy" ${c.money < price ? "disabled" : ""}>Kaufen</button>
        <button type="button" class="btn" data-act="back">Zurück zum Hof</button></p>
      </section>`, "result");
    const after = (then: () => void) => this.complete("test2", then);
    this.on("[data-act=buy]", () => after(() => this.buy(dealerStock(c).find((x) => x.id === st.id))));
    this.on("[data-act=back]", () => after(() => this.dealer()));
  }

  private raceResult(e: RaceEvent, o: DriveOutcome, wearCost: number) {
    const c = this.c!;
    const car = activeCar(c);
    const type = e.type;
    const more = { distM: e.distM, surface: e.surface };
    const red = o.redLightS !== undefined;
    const finished = !o.aborted && !red && (type === "drag" ? !!o.drag : type === "vmax" ? o.vmaxKmh !== undefined : o.timeS > 0 && (type !== "hill" || o.penaltyS !== undefined));
    const per100 = type === "efficiency" ? per100km(o.fuelRunL ?? o.fuelUsedL, ECO.distM / 1000) : undefined;
    const lose = type === "vmax" ? 0 : 99;
    const score = !finished ? lose
      : type === "drag" ? dragScore(o.drag!, indexOf(car.carId, "drag"))
      : type === "vmax" ? vmaxScore(o.vmaxKmh!, indexOf(car.carId, "vmax"))
      : type === "hill" ? hillScore(o.timeS, o.penaltyS ?? 0, indexOf(car.carId, "hill", e.distM, e.surface))
      : ecoScore(per100!, o.timeS, ECO.limitS);
    const me: FieldEntry = { name: "Du", carName: libOf(car).name, player: true, drag: o.drag, vmaxKmh: o.vmaxKmh, timeS: o.timeS, penaltyS: o.penaltyS, per100, score };
    const field: FieldEntry[] = e.rival ? [me, entryOf(e.rival.name, e.rival.carId, e.rival, type, more)] : [me, ...opponentEntries(car.carId, e.id, type, 4, more)];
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
    if (finished && place === 1) recordWin(c, e);
    prize += bet;
    if (finished) {
      if (o.drag) c.best.etS = Math.min(c.best.etS ?? 999, o.drag.etS);
      if (type === "vmax" && o.vmaxKmh) c.best.vmaxKmh = Math.max(c.best.vmaxKmh ?? 0, o.vmaxKmh);
      if (type === "hill" && !e.distM && !e.surface) c.best.hillS = Math.min(c.best.hillS ?? 9999, o.timeS + (o.penaltyS ?? 0));
      if (type === "hill" && !o.penaltyS && !c.done.includes("hillClean")) c.done.push("hillClean");
      if (per100 !== undefined) c.best.ecoPer100 = Math.min(c.best.ecoPer100 ?? 99, per100);
    }
    this.pay(prize);
    const rivalName = e.rival?.name ?? "";
    const handicap = e.rival && (type === "drag" || type === "hill") ? indexOf(e.rival.carId, type, e.distM, e.surface) - indexOf(car.carId, type, e.distM, e.surface) : 0;
    const idx = (f: FieldEntry) => (f.score < 90 ? `${f.score >= 0 ? "+" : "−"}${fmt(Math.abs(f.score), 2)}` : "–");
    const cells = (f: FieldEntry): string => {
      if (type === "drag") return `<td class="num">${f.player && red ? `<b class="is-red">${sec(o.redLightS!)}</b>` : f.drag ? sec(f.drag.reactionS) : "–"}</td><td class="num">${f.player && red ? "DQ" : f.drag ? sec(f.drag.etS) : "DNF"}</td><td class="num">${idx(f)}</td>`;
      if (type === "vmax") return `<td class="num">${f.vmaxKmh ? `${fmt(f.vmaxKmh)} km/h` : "DNF"}</td><td class="num">${fmt(f.score * 100, 1)} %</td>`;
      if (type === "hill") return `<td class="num">${f.player && red ? "DQ" : f.timeS && f.score < 90 ? mmss(f.timeS) : "DNF"}</td><td class="num">${f.penaltyS ? `+${f.penaltyS} s` : "–"}</td><td class="num">${idx(f)}</td>`;
      return `<td class="num">${f.per100 !== undefined && f.score < 90 ? fmt(f.per100, 2) : "–"}</td><td class="num">${f.timeS ? mmss(f.timeS) : "–"}</td><td class="num">${f.score < 90 ? fmt(f.score, 2) : "–"}</td>`;
    };
    const row = (f: FieldEntry, k: number) => `<tr class="${f.player ? "is-me" : ""}"><td>${k + 1}.</td><td>${esc(f.name)}<small>${esc(f.carName)}</small></td>${cells(f)}</tr>`;
    const head = "<th>Platz</th><th>Fahrer</th>" + { drag: "<th>RT</th><th>ET</th><th>Index</th>", vmax: "<th>Vmax</th><th>Index</th>", hill: "<th>Zeit</th><th>Strafe</th><th>Index</th>", efficiency: "<th>l/100</th><th>Zeit</th><th>Wertung</th>" }[type];
    const note = {
      drag: "Index-Rennen: Reaktion plus ET minus der Bestzeit des eigenen Modells. Wer am weitesten darunter bleibt, gewinnt.",
      vmax: "Index: Anteil an der Höchstgeschwindigkeit des eigenen Modells.",
      hill: `Index: Zeit plus Strafsekunden minus die Bestzeit des eigenen Modells. Kurve mehr als 10 % zu schnell: +5 s.`,
      efficiency: `Wertung: l/100 km, dazu 0,3 je angefangene 10 s über dem Zeitlimit von ${mmss(ECO.limitS)}. Kleinster Wert gewinnt.`,
    }[type];
    const won = objectiveMet(e, finished, place);
    this.show(`
      <section class="plate result">
        <h2>${e.title}: ${finished ? `Platz ${place} von ${field.length}` : red ? "Rotlicht, disqualifiziert" : "nicht im Ziel"}</h2>
        ${red ? `<p class="result__red" role="alert">Du warst ${fmt(-o.redLightS!, 2)} s vor Grün auf dem Gas oder unterwegs. Erst bei Grün losfahren.</p>` : ""}
        ${o.drag ? `<dl class="result__dl num">
          <div><dt>Reaktion</dt><dd>${sec(o.drag.reactionS)}</dd></div><div><dt>60 ft</dt><dd>${sec(o.drag.sixtyFtS)}</dd></div>
          <div><dt>ET</dt><dd>${sec(o.drag.etS)}</dd></div><div><dt>Trap</dt><dd>${fmt(o.drag.trapKmh, 1)} km/h</dd></div></dl>` : ""}
        ${type === "hill" && finished ? `<dl class="result__dl num"><div><dt>Zeit</dt><dd>${mmss(o.timeS)} min</dd></div><div><dt>Strafe</dt><dd>${o.penaltyS ? `+${o.penaltyS} s (${o.missed!.join(", ")})` : "keine ✔"}</dd></div>${(o.fade ?? 0) > 0.05 ? `<div><dt>Bremsen</dt><dd>bis ${fmt((o.fade ?? 0) * 100)} % schwächer</dd></div>` : ""}</dl>` : ""}
        ${type === "efficiency" && finished ? `<dl class="result__dl num"><div><dt>Verbrauch</dt><dd>${fmt(per100!, 2)} l/100 km</dd></div><div><dt>Zeit</dt><dd>${mmss(o.timeS)} ${o.timeS <= ECO.limitS ? "✔" : "(über dem Limit)"}</dd></div><div><dt>Sprit</dt><dd>${fmt(o.fuelUsedL, 2)} l</dd></div></dl>` : ""}
        ${handicap ? `<p class="result__note">Vorgabe nach Index: Du startest ${fmt(Math.abs(handicap), 2)} s ${handicap > 0 ? "vor" : "hinter"} ${esc(rivalName)}.</p>` : ""}
        <div class="result__scroll"><table class="result__tab"><thead><tr>${head}</tr></thead><tbody>${sorted.map(row).join("")}</tbody></table></div>
        <dl class="result__dl num">
          <div><dt>Preisgeld</dt><dd class="result__prize">${prize >= 0 ? "+" : "−"}${eur(Math.abs(prize))}${bet ? ` (Wette ${bet > 0 ? "+" : "−"}${eur(Math.abs(bet))})` : ""}</dd></div>
          ${e.entry ? `<div><dt>Startgeld</dt><dd>−${eur(e.entry)}</dd></div>` : ""}
          <div><dt>Verschleiß</dt><dd>${eur(wearCost)} Reparatur</dd></div>
        </dl>
        ${e.needPlace && finished && !won ? `<p class="result__red">Für die Qualifikation brauchst du Platz ${e.needPlace} oder besser.</p>` : ""}
        <p class="result__note">${note}</p>
        <button type="button" class="btn btn--primary" data-act="next">Weiter</button>
      </section>`, "result");
    this.on("[data-act=next]", () => {
      if (e.rival && !won) return this.scene(SCENES[chapterOf(c).objectives.at(-1)!.id === e.objective ? chapterOf(c).lost : "rivalLost"]!, () => this.hub());
      if (won) this.complete(e.objective, () => this.hub());
      else this.hub();
    });
  }
}

/** What a new chapter brings: its events, the dealer's new cars, a new tuning stage. */
function unlockText(c: CareerState): string {
  const ev = EVENTS.filter((e) => e.chapter === c.chapter).map((e) => e.title);
  const cars = dealerStock(c).filter((s) => s.chapter === c.chapter).length;
  const stage = ([2, 3] as const).find((s) => STAGE_CHAPTER[s] === c.chapter);
  return [ev.length ? `Neu: ${ev.join(", ")}.` : "", cars ? `Kemper hat ${cars} neue Autos im Hof.` : "", stage ? `In der Werkstatt gibt es jetzt ${STAGE_LABELS[stage]}.` : ""].filter(Boolean).join(" ");
}
