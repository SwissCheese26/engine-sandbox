// Karriere (#199), run from smoke.mjs: the Sandbox's C1 with an extreme final drive does not leak into the career's C1
// (1st gear tops out at factory speed), the career drive has no free settings, a starting car is picked from three,
// a refuel left half-way keeps the litres and the place at the pump, a delivery left half-way resumes where it
// stopped (also after a reload) and pays out at the door with Gerd's reaction and the chapter goal ticked. The world
// shows its day, time and weather in the hub; the station is reached over the town map; the workshop's diagnosis
// shows the faults with part and labour prices, then a fault is repaired.
import { join } from "node:path";
import { arrive } from "./career-travel.mjs";

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const save = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("pruefzelle.career") ?? "null"));
/** Top speed in 1st gear at the rev limiter, km/h (the limiter speed in top gear scaled by the ratios). */
const gear1 = (page) => page.evaluate(() => {
  const d = window.__pruefzelle.drivetrain;
  const r = d.gearbox.ratios;
  return (d.rpmVmaxKmh * r.at(-1)) / r[0];
});
const visible = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length > 0), sel);

async function closeTalk(page) {
  for (let i = 0; i < 12 && (await page.isVisible("dialog.talk[open]")); i++) {
    const next = await page.$("dialog.talk[open] [data-next]");
    if (next) await next.click();
    else await page.click("dialog.talk[open] [data-choice]");
    await page.waitForTimeout(80);
  }
}

export async function careerWorldChecks({ browser, base, outDir, failures, errors, label, viewport }) {
  const page = await browser.newPage({ viewport });
  page.on("pageerror", (e) => errors.push(`${label}: pageerror (Karriere #199): ${e.message}`));
  const fail = (m) => failures.push(`${label} Karriere #199: ${m}`);
  const shot = (n) => page.screenshot({ path: join(outDir, `${label}-c199-${n}.png`), fullPage: n !== "drive" });
  const noOverflow = async (where) => {
    const o = await overflow(page);
    if (o > 1) fail(`${where}: ${o} px horizontaler Überlauf`);
  };
  try {
    await page.goto(base + "#menu");
    await page.evaluate(() => {
      localStorage.clear();
      // a Sandbox warm start and fuel price that the career must not take (review #200)
      localStorage.setItem("pruefzelle.settings", JSON.stringify({ sandboxIntro: false, startWarm: true, fuelPrice: { diesel: 9, petrol: 9 } }));
    });
    // --- Sandbox: the C1 with an extreme long final drive -------------------------------------------------------
    await page.goto(base + "#menu");
    await page.click('a.door[data-mode="sandbox"]');
    await page.click('.wizard[open] [data-kind="car"]');
    await page.click('.wizard[open] input[name="vehicle"][value="car-citroen-c1-10"]', { force: true });
    await page.click('.wizard[open] [data-nav="next"]');
    await page.click('.wizard[open] input[name="route"][value="static"]', { force: true });
    await page.click('.wizard[open] [data-nav="next"]');
    await page.click('.wizard[open] [data-nav="next"]');
    await page.waitForFunction(() => location.hash === "#sandbox" && window.__pruefzelle?.cfg.id === "lib-toyota-1kr-fe", null, { timeout: 8000 });
    const factory = await gear1(page);
    await page.evaluate(() => {
      const i = document.querySelector("#app .screen--sandbox [data-control=final-drive]") ?? document.querySelector("[data-control=final-drive]");
      i.value = "2.5";
      i.dispatchEvent(new Event("input", { bubbles: true }));
      i.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForTimeout(300);
    const tuned = await gear1(page);
    if (!(tuned > factory * 1.2)) fail(`Sandbox-Achsübersetzung wirkt nicht (${tuned.toFixed(0)} vs. ${factory.toFixed(0)} km/h)`);
    const sandboxCustom = await page.evaluate(() => localStorage.getItem("pruefzelle.vehicleCustom"));
    if (!/2\.5/.test(sandboxCustom ?? "")) fail(`Sandbox speichert die Achsübersetzung nicht (${sandboxCustom})`);

    // --- new career: pick the C1 ----------------------------------------------------------------------------------
    await page.goto(base + "#career");
    await page.waitForSelector(".startcar [data-start]");
    if ((await page.$$(".startcar [data-start]")).length !== 3) fail("nicht drei Startautos");
    await noOverflow("Startauto-Wahl");
    await shot("start");
    await page.click('[data-start="c1"]');
    await closeTalk(page);
    await page.waitForSelector(".garage");
    await noOverflow("Hub");
    const world = await page.textContent(".world");
    if (!/Tag 1/.test(world) || !/(Trocken|Regen|Kalt|Heiß)/.test(world) || !/°C/.test(world)) fail(`Hub zeigt Tag/Wetter nicht: ${world}`);
    if (!(await page.isVisible(".tmap__pin.is-here"))) fail("Karte ohne Du-bist-hier");
    await shot("hub");

    // --- over the map to the station: factory C1, no free settings -----------------------------------------------
    await page.click('[data-go="tanke"]');
    await page.waitForSelector(".rhud", { timeout: 30000 });
    await page.waitForTimeout(300);
    const careerG1 = await gear1(page);
    if (await page.evaluate(() => window.__pruefzelle.inputs.startWarm)) fail("Warmstart aus den Einstellungen gilt in der Karriere");
    if (Math.abs(careerG1 - factory) > 0.5) fail(`C1 der Karriere: 1. Gang bis ${careerG1.toFixed(0)} km/h statt Werk ${factory.toFixed(0)} km/h`);
    for (const sel of [".screen--career .bench-toggle", ".screen--career [data-control=final-drive]", ".screen--career [data-control=terrain]", ".screen--career [data-control=weather]", ".screen--career [data-control=tyre]", ".screen--career [data-control=mode]", ".screen--career [data-control=refuel]"]) {
      if (await visible(page, sel)) fail(`freie Einstellung in der Karriere sichtbar: ${sel}`);
    }
    await noOverflow("Fahrt");
    await shot("drive");
    await page.evaluate(() => window.__pruefzelle.drivetrain.setPosition(1200));
    await page.waitForSelector(".pump [data-act=nozzle]", { timeout: 8000 });

    if (!/1,75 €\/l/.test(await page.textContent(".pump__kind"))) fail(`Spritpreis der Einstellungen gilt in der Karriere: ${await page.textContent(".pump__kind")}`);
    // --- refuel half-way, leave, come back: litres and place kept --------------------------------------------------
    const money0 = (await save(page)).money;
    const fuel0 = (await save(page)).cars[0].fuelL;
    const nozzle = await page.$(".pump [data-act=nozzle]");
    const box = await nozzle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1200);
    await page.mouse.up();
    await page.waitForTimeout(100);
    await noOverflow("Zapfsäule");
    await shot("pump");
    await page.goto(base + "#menu");
    await page.reload();
    const s1 = await save(page);
    if (!(s1.cars[0].fuelL > fuel0 + 1)) fail(`getankte Liter nach Abbruch weg (${fuel0} → ${s1.cars[0].fuelL} l)`);
    if (!(s1.money < money0)) fail("getankte Liter nicht bezahlt");
    if (s1.at !== "tanke") fail(`Position an der Tankstelle nicht gespeichert (${s1.at})`);
    await page.goto(base + "#career");
    await page.waitForSelector(".garage");
    await closeTalk(page);
    if (!/Zapfsäule/.test(await page.textContent("[data-act=station]"))) fail("Hub zeigt nicht, dass du an der Zapfsäule stehst");
    await page.click("[data-act=station]");
    if (!(await page.isVisible(".pump [data-act=nozzle]"))) fail("zurück an der Zapfsäule: wieder eine Fahrt statt weitertanken");
    await page.click(".pump [data-act=pay]");
    await closeTalk(page);

    // --- delivery: leave half-way, reload, resume, deliver ---------------------------------------------------------
    await page.waitForSelector(".garage");
    await page.click("[data-act=jobs]");
    await page.click("[data-job=job1]");
    // first over the map to the sawmill, then the delivery starts there
    await arrive(page);
    await page.waitForSelector(".career__drive[data-kind=job] .rhud", { timeout: 30000 });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__pruefzelle.drivetrain.setPosition(1500));
    await page.waitForTimeout(200);
    await page.click(".screen--career .cell__menu");
    await page.waitForSelector(".garage");
    await page.reload();
    const s2 = await save(page);
    const jt = s2.trips?.find((t) => t.kind === "job");
    if (!(jt && Math.abs(jt.posM - 1500) < 20)) fail(`Lieferfahrt nicht gemerkt (${JSON.stringify(s2.trips)})`);
    await page.waitForSelector(".garage");
    await page.click("[data-act=jobs]");
    if (!/Weiterfahren/.test(await page.textContent("[data-job=job1]"))) fail("Job zeigt kein Weiterfahren");
    await page.click("[data-job=job1]");
    await page.waitForSelector(".rhud", { timeout: 30000 });
    const p0 = await page.evaluate(() => window.__pruefzelle.drivetrain.state.positionM);
    if (Math.abs(p0 - 1500) > 20) fail(`Lieferfahrt beginnt nicht an der gemerkten Stelle (${p0} m)`);
    // 60 m short of the door used to do nothing without a word ("wenn ich liefere, passiert nichts")
    await page.evaluate(() => window.__pruefzelle.drivetrain.setPosition(3940));
    const money1 = (await save(page)).money;
    await page.waitForSelector(".result", { timeout: 8000 }).catch(() => fail("Lieferung kurz vor der Tür nicht abgeschlossen"));
    const res = await page.textContent(".result");
    if (!/Lohn/.test(res) || !/Zeit/.test(res) || !/Sprit/.test(res)) fail(`Ergebnis ohne Lohn/Zeit/Sprit: ${res.slice(0, 120)}`);
    const money2 = (await save(page)).money;
    if (!(money2 > money1)) fail(`Lieferung nicht bezahlt (${money1} → ${money2})`);
    if ((await save(page)).trips.some((t) => t.kind === "job")) fail("abgeschlossene Lieferung bleibt als Fahrt gemerkt");
    await noOverflow("Lieferergebnis");
    await shot("result");
    await page.click(".result [data-act=hub]");
    await page.waitForSelector("dialog.talk[open] .talk__who--gerd", { timeout: 3000 }).catch(() => fail("keine Reaktion von Gerd nach der Lieferung"));
    await closeTalk(page);
    const goal = await page.$$eval(".chapter__goals li.is-done", (l) => l.map((x) => x.textContent).join("|"));
    if (!/Lieferauftrag/.test(goal)) fail(`Kapitelziel Lieferauftrag nicht abgehakt (${goal})`);

    // --- workshop: diagnosis, prices, repair one fault ----------------------------------------------------------
    // the workshop is a drive away from the sawmill (review #201)
    if (!(await page.isVisible(".garage__guess"))) fail("Hub zeigt ohne Diagnose genaue Verschleißwerte");
    await page.click("[data-act=shop]");
    await arrive(page);
    await page.waitForSelector("[data-act=diag]");
    if (await page.$("[data-fix]")) fail("Reparaturpreise ohne Diagnose sichtbar");
    if (!/Kupplung\?/.test(await page.textContent(".shop__list"))) fail("kein vager Hinweis zur Kupplung ohne Diagnose");
    const m3 = (await save(page)).money;
    await page.click("[data-act=diag]");
    await page.waitForSelector("[data-fix=clutch]");
    if (!((await save(page)).money < m3)) fail("Diagnose kostet nichts");
    const row = await page.textContent(".fault:has([data-fix=clutch])");
    if (!/Teile/.test(row) || !/Arbeit/.test(row)) fail(`Befund ohne Teile/Arbeit: ${row}`);
    await noOverflow("Werkstatt mit Befund");
    await shot("diagnose");
    const m4 = (await save(page)).money;
    await page.click("[data-fix=clutch]");
    await page.waitForTimeout(200);
    const s4 = await save(page);
    if (s4.cars[0].cond.clutch !== 100 || !(s4.money < m4)) fail("Kupplung nicht repariert/bezahlt");

    // --- the Sandbox still has its own C1 ----------------------------------------------------------------------------
    const after = await page.evaluate(() => localStorage.getItem("pruefzelle.vehicleCustom"));
    if (after !== sandboxCustom) fail(`Karriere hat die Sandbox-Einstellungen verändert (${after})`);
  } catch (e) {
    fail(`Ablauf abgebrochen: ${e.message.split("\n")[0]}`);
    await page.screenshot({ path: join(outDir, `${label}-c199-error.png`) }).catch(() => {});
  } finally {
    await page.close();
  }
}
