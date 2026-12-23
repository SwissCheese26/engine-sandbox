// Karriere part 2 (#42), run from smoke.mjs: a v1 save at the end of chapter 1 (fixture) migrates into chapter 2 with
// its intro, a test drive at the dealer and the purchase (money follows), the Alpenpass hill climb to the result, and
// (save moved on to chapter 3) the efficiency challenge with its sponsor choice. The long routes are shortened by
// moving the car along the route (Drivetrain.setPosition): corners passed that way are taken at walking pace.
// No horizontal overflow at 390/360 px and on a tablet.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { arrive } from "./career-travel.mjs";

const FIXTURE = readFileSync(new URL("./fixtures/career-v1-chapter1-done.json", import.meta.url), "utf8");
const money = (page) => page.$eval(".career__money", (e) => Number(e.textContent.replace(/[^\d-]/g, "")));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const career = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("pruefzelle.career")));

/** Clicks through the open dialogue (Weiter, or a choice); returns the lines seen. */
async function talk(page, choice) {
  const seen = [];
  for (let i = 0; i < 20 && (await page.isVisible("dialog.talk[open]")); i++) {
    seen.push(await page.textContent("dialog.talk .talk__line"));
    if (choice !== undefined && (await page.isVisible("dialog.talk [data-choice]"))) await page.click(`dialog.talk [data-choice="${choice}"]`);
    else await page.click("dialog.talk [data-next]");
  }
  return seen;
}

/** Engine on and a forward gear; `jump` moves the car along the route once it rolls (m). */
async function start(page, viewport) {
  await arrive(page);
  await page.waitForSelector(".rhud", { timeout: 90000 });
  await page.waitForTimeout(500);
  await page.mouse.click(viewport.width / 2, 5);
  await page.keyboard.press("i");
  await page.keyboard.down("a");
  await page.waitForTimeout(1200);
  await page.keyboard.up("a");
  await page.evaluate(() => {
    const d = window.__pruefzelle.drivetrain;
    for (let i = 0; i < 8 && d.state.gear < 1; i++) d.shift(1);
  });
}

const jump = (page, m) => page.evaluate((m) => {
  const d = window.__pruefzelle.drivetrain;
  d.setPosition((d.state.positionM ?? 0) + m);
}, m);

export async function careerTwoChecks({ browser, base, outDir, failures, errors, label, viewport }) {
  const page = await browser.newPage({ viewport });
  page.on("console", (m) => {
    if (m.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(`${m.text()} ${m.location()?.url ?? ""}`)) errors.push(`${label}: console.error (Karriere 2): ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`${label}: pageerror (Karriere 2): ${e.message}`));
  const fail = (m) => failures.push(`${label} Karriere 2: ${m}`);
  const shot = (n) => page.screenshot({ path: join(outDir, `${label}-career2-${n}.png`), fullPage: true });
  try {
    await page.goto(base + "#menu");
    await page.evaluate((f) => localStorage.setItem("pruefzelle.career", f), FIXTURE);
    await page.click('a.door[data-mode="career"]');
    // chapter 1 done in v1: the migrated save goes on with the chapter 2 unlocks and intro
    await page.waitForSelector("dialog.talk[open]", { timeout: 5000 });
    const lines = await talk(page);
    if (!/Kapitel 2/.test(lines[0] ?? "")) fail(`kein Kapitel-2-Auftakt: ${lines[0]}`);
    if (lines.length < 4) fail(`Intro zu kurz (${lines.length} Zeilen)`);
    if (!/Kapitel 2/.test(await page.textContent(".chapter h3"))) fail("Werkstatt zeigt nicht Kapitel 2");
    if (!(await page.isVisible(".gdoor.is-hot[data-act=dealer]"))) fail("Autohaus nicht als nächstes Ziel markiert");
    if ((await career(page)).v !== 3) fail("Spielstand nicht auf v3 migriert");
    if ((await overflow(page)) > 0) fail("Werkstatt (Kapitel 2) scrollt horizontal");
    await shot("hub");

    // dealer: test drive the Golf, then buy it
    await page.click("[data-act=dealer]");
    await arrive(page);
    if ((await overflow(page)) > 0) fail("Autohaus scrollt horizontal");
    await shot("dealer");
    const price = Number((await page.$eval("[data-buy=s-golf6]", (b) => b.closest("li").querySelector(".num b").textContent)).replace(/[^\d]/g, ""));
    await page.click("[data-test=s-golf6]");
    await start(page, viewport);
    await page.keyboard.down("w");
    await page.waitForTimeout(1500);
    await jump(page, 1600);
    await page.waitForSelector(".result", { timeout: 20000 });
    await page.keyboard.up("w");
    if (!/Probefahrt/.test(await page.textContent(".result h2"))) fail("kein Probefahrt-Ergebnis");
    if ((await overflow(page)) > 0) fail("Probefahrt-Ergebnis scrollt horizontal");
    await shot("testdrive");
    const m0 = await money(page);
    await page.click(".result [data-act=buy]");
    await talk(page);
    await page.waitForTimeout(1000);
    if ((await money(page)) !== m0 - price) fail(`Kauf: Geld ${await money(page)} statt ${m0} − ${price}`);
    if (!/Golf 6/.test(await page.textContent(".garage__name"))) fail(`gekauftes Auto ist nicht aktiv: ${await page.textContent(".garage__name")}`);
    const c = await career(page);
    if (c.cars.length !== 2 || !c.done.includes("test2")) fail(`Spielstand nach Kauf: ${c.cars.length} Autos, test2 ${c.done.includes("test2")}`);

    // the Alpenpass hill climb
    const m1 = await money(page);
    await page.click("[data-act=races]");
    await page.click("[data-ev=hill2]");
    await start(page, viewport);
    await page.waitForFunction(() => document.querySelector(".rhud__tree i.g.on"), null, { timeout: 10000 });
    await page.keyboard.down("w");
    await page.waitForTimeout(2500);
    if (!/Mühlenkurve|Kehre|km\/h/.test(await page.textContent(".rhud__sub"))) fail(`Bergrennen-HUD ohne Kurvenhinweis: ${await page.textContent(".rhud__sub")}`);
    if ((await overflow(page)) > 0) fail("Bergrennen scrollt horizontal");
    await page.screenshot({ path: join(outDir, `${label}-career2-hill-drive.png`) });
    await jump(page, 5850);
    await page.waitForSelector(".result", { timeout: 60000 });
    await page.keyboard.up("w");
    const res = await page.textContent(".result");
    if (!/Platz \d von 5/.test(res) || !/Strafe/.test(res)) fail(`Bergrennen-Ergebnis unvollständig: ${res.slice(0, 120)}`);
    const prize = await page.textContent(".result__prize");
    await page.waitForTimeout(1000);
    const prizeEur = Number(prize.replace(/[^\d]/g, "")) * (prize.includes("−") ? -1 : 1);
    if ((await money(page)) !== m1 - 40 + prizeEur) fail(`Geld nach dem Bergrennen ${await money(page)}, erwartet ${m1} − 40 + ${prizeEur}`);
    if ((await overflow(page)) > 0) fail("Bergrennen-Ergebnis scrollt horizontal");
    await shot("hill-result");
    await page.click(".result [data-act=next]");
    await talk(page);
    if (!(await career(page)).done.includes("hill2")) fail("Bergrennen-Training nicht als erledigt gespeichert");

    // chapter 3: the efficiency challenge (save moved on: Dennis beaten on the hill); the career is left first and
    // the page reloaded, so nothing in memory writes over the moved-on save
    await page.goto(base + "#menu");
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem("pruefzelle.career"));
      c.chapter = 3;
      c.done.push("rival2", "seen:intro3");
      c.money = Math.max(c.money, 500);
      localStorage.setItem("pruefzelle.career", JSON.stringify(c));
    });
    await page.goto(base + "#career");
    await page.reload();
    await page.waitForSelector(".chapter h3");
    if (!/Kapitel 3/.test(await page.textContent(".chapter h3"))) fail("Werkstatt zeigt nicht Kapitel 3");
    await page.click("[data-act=races]");
    await page.click("[data-ev=eco3]");
    await start(page, viewport);
    await page.keyboard.down("w");
    await page.waitForTimeout(2000);
    await page.keyboard.up("w");
    if (!/l\/100 km/.test(await page.textContent(".rhud__sub"))) fail(`Effizienz-HUD ohne Verbrauch: ${await page.textContent(".rhud__sub")}`);
    await jump(page, 5900);
    await page.keyboard.down("w");
    await page.waitForSelector(".result", { timeout: 60000 });
    await page.keyboard.up("w");
    const eco = await page.textContent(".result");
    if (!/Platz \d von 5/.test(eco) || !/l\/100 km/.test(eco)) fail(`Effizienz-Ergebnis unvollständig: ${eco.slice(0, 120)}`);
    if ((await overflow(page)) > 0) fail("Effizienz-Ergebnis scrollt horizontal");
    await shot("eco-result");
    await page.click(".result [data-act=next]");
    // the sponsor asks: declined, Gerd remembers it
    const said = await talk(page, 1);
    if (!said.some((l) => /Mühle/.test(l))) fail("Sponsor-Szene fehlt nach dem Pokal");
    const c3 = await career(page);
    if (!c3.done.includes("eco3") || !c3.done.includes("nosponsor")) fail(`Pokal/Wahl nicht gespeichert: ${c3.done.join(",")}`);
    // tablet portrait: hub and dealer as a closed block, nothing sticks out
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.goto(base + "#menu");
    await page.goto(base + "#career");
    if ((await overflow(page)) > 0) fail("Werkstatt scrollt auf dem Tablet horizontal");
    await page.click("[data-act=dealer]");
    await arrive(page);
    if ((await overflow(page)) > 0) fail("Autohaus scrollt auf dem Tablet horizontal");
    if (label === "mobile") await page.screenshot({ path: join(outDir, "tablet-career2-dealer.png"), fullPage: true });
    console.log(`${label}: Karriere 2 ok (Kauf ${price} €, Bergrennen ${prize.trim()})`);
  } catch (e) {
    await page.screenshot({ path: join(outDir, `${label}-career2-fehler.png`), fullPage: true }).catch(() => {});
    fail(`Ausnahme: ${e?.message?.split("\n").slice(0, 3).join(" ") ?? e}`);
  } finally {
    await page.close();
  }
}
