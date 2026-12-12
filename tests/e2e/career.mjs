// Karriere (#42, v1), run from smoke.mjs: new career (beater, 3000 €, intro scene), a drag race with start lights to
// the result (time, place, prize), the rival bet scene, repair and a tuning part with the money following each step.
// No horizontal overflow at 390 and 360 px.
import { join } from "node:path";

const money = (page) => page.$eval(".career__money", (e) => Number(e.textContent.replace(/[^\d-]/g, "")));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

export async function careerChecks({ browser, base, outDir, failures, errors, label, viewport }) {
  const page = await browser.newPage({ viewport });
  page.on("console", (m) => {
    if (m.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(`${m.text()} ${m.location()?.url ?? ""}`)) errors.push(`${label}: console.error (Karriere): ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`${label}: pageerror (Karriere): ${e.message}`));
  const fail = (m) => failures.push(`${label} Karriere: ${m}`);
  const shot = (n) => page.screenshot({ path: join(outDir, `${label}-career-${n}.png`), fullPage: n !== "drive" });
  try {
    await page.goto(base + "#menu");
    await page.evaluate(() => localStorage.removeItem("pruefzelle.career"));
    await page.click('a.door[data-mode="career"]');
    await page.click("[data-act=new]");
    // intro: five short lines, one at a time
    for (let i = 0; i < 5; i++) await page.click("dialog.talk [data-next]");
    if (await page.isVisible("dialog.talk[open]")) fail("Intro-Dialog bleibt offen");
    const car = await page.textContent(".garage__name");
    if (!/Citroën C1/.test(car)) fail(`Startauto ist ${car}`);
    if ((await money(page)) !== 3000) fail(`Startgeld ${await money(page)} statt 3000 €`);
    if (!(await page.isVisible(".gdoor.is-hot[data-act=station]"))) fail("Tankstelle ist nicht als nächstes Ziel markiert");
    if ((await overflow(page)) > 0) fail("Werkstatt scrollt horizontal");
    await shot("hub");

    // straight to the Friday quarter mile (refuel drive and job done, half a tank)
    await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem("pruefzelle.career"));
      c.done.push("tank1", "job1");
      c.cars[0].fuelL = 20;
      localStorage.setItem("pruefzelle.career", JSON.stringify(c));
    });
    await page.goto(base + "#menu");
    await page.goto(base + "#career");
    const m0 = await money(page);
    await page.click("[data-act=races]");
    await page.click("[data-ev=drag1]");
    await page.waitForSelector(".rhud", { timeout: 30000 });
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
    await page.waitForFunction(() => document.querySelector(".rhud__tree i.g.on"), null, { timeout: 8000 });
    await page.keyboard.down("w");
    if ((await overflow(page)) > 0) fail("Rennen scrollt horizontal");
    await shot("drive");
    // the test driver shifts near the limiter
    const shifter = setInterval(() => page.evaluate(() => {
      const a = window.__pruefzelle;
      if (a && a.drivetrain.state.gear < a.drivetrain.state.gearCount && a.sim?.state.rpm > 6000) a.drivetrain.shift(1);
    }).catch(() => {}), 150);
    await page.waitForSelector(".result", { timeout: 60000 }).finally(() => clearInterval(shifter));
    await page.keyboard.up("w");
    const res = await page.textContent(".result");
    if (!/Platz \d von \d/.test(res)) fail(`kein Platz im Ergebnis: ${res.slice(0, 80)}`);
    if (!/ET/.test(res) || !/Trap/.test(res)) fail("ET/Trap fehlen im Ergebnis");
    const prize = await page.textContent(".result__prize");
    await page.waitForTimeout(1000);
    const m1 = await money(page);
    const prizeEur = Number(prize.replace(/[^\d]/g, "")) * (prize.includes("−") ? -1 : 1);
    if (m1 !== m0 - 30 + prizeEur) fail(`Geld nach dem Rennen ${m1}, erwartet ${m0} − 30 + ${prizeEur}`);
    if ((await overflow(page)) > 0) fail("Ergebnis scrollt horizontal");
    await shot("result");

    // Dennis challenges: bet choice, then back in the garage
    await page.click(".result [data-act=next]");
    await page.click("dialog.talk [data-next]");
    await page.click('dialog.talk [data-choice="1"]');
    await page.click("dialog.talk [data-next]");
    if (!(await page.isVisible(".garage"))) fail("nach der Wette nicht zurück in der Werkstatt");
    const bet = await page.evaluate(() => JSON.parse(localStorage.getItem("pruefzelle.career")).bet);
    if (bet !== 200) fail(`Wette ${bet} statt 200`);

    // Werkstatt: new tyres, Stage 1
    await page.click("[data-act=shop]");
    const m2 = await money(page);
    const fix = await page.textContent("[data-fix=tyres]");
    const cost = Number(fix.replace(/[^\d]/g, ""));
    await page.click("[data-fix=tyres]");
    await page.waitForTimeout(1000);
    if ((await money(page)) !== m2 - cost) fail(`Reparatur: ${await money(page)} statt ${m2 - cost}`);
    if (!/in Ordnung/.test(await page.textContent("[data-fix=tyres]"))) fail("Reifen nach der Reparatur nicht in Ordnung");
    await page.click("[data-stage='1']");
    await page.waitForTimeout(1200);
    if ((await money(page)) !== m2 - cost - 450) fail(`Stage 1: ${await money(page)} statt ${m2 - cost - 450}`);
    if (!(await page.isVisible(".dyno__row.is-after"))) fail("kein Prüfstandslauf nach dem Kauf");
    if ((await overflow(page)) > 0) fail("Werkstatt (Shop) scrollt horizontal");
    await shot("shop");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("pruefzelle.career")).cars[0]);
    if (saved.stage !== 1 || saved.cond.tyres !== 100) fail(`Spielstand: Stage ${saved.stage}, Reifen ${saved.cond.tyres}`);
    console.log(`${label}: Karriere ok (Rennen ${prize.trim()}, Reifen ${cost} €)`);
  } catch (e) {
    fail(`Ausnahme: ${e?.message?.split("\n").slice(0, 3).join(" ") ?? e}`);
  } finally {
    await page.close();
  }
}
