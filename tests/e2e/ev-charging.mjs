// E2E for charging and the Tesla extras (#108), run from smoke.mjs. Plaid via the guided start; "10 %", then a DC
// charging session: the curve renders while it charges, "Vorspulen" jumps to 80 % with time, kWh and cost; "Fertig"
// sets the state of charge. Extras: Furz-Modus button (setting), Rainbow Road (5 taps on the E-Tuner title) on the
// E-Tacho. No horizontal overflow, the dialog fits the screen.
import { join } from "node:path";

const num = (t) => Number(String(t ?? "").replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, ""));

export async function evChargingChecks({ browser, base, outDir, failures, errors, label, viewport }) {
  const touch = viewport.width < 1100;
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: viewport.width < 700 });
  const fail = (m) => failures.push(`${label}: Laden/Extras: ${m}`);
  page.on("console", (m) => {
    if (m.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(`${m.text()} ${m.location()?.url ?? ""}`)) errors.push(`${label}: console.error (Laden): ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`${label}: pageerror (Laden): ${e.message}`));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(base, { waitUntil: "load" });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("pruefzelle.settings", JSON.stringify({ shiftPad: "on", fartMode: true })); });
  await page.reload({ waitUntil: "load" });
  await page.click('a.door[href="#sandbox"]');
  await page.waitForSelector(".wizard[open] [data-step='1']:not([hidden])");
  await page.click('.wizard [data-kind="car"]');
  if (await page.isVisible('.wizard[open] [data-step="1"]:not([hidden])')) await page.click('.wizard [data-nav="next"]');
  await page.click('.wizard__vehicle:has(input[value="ev-tesla-model-s-plaid"])');
  await page.click('.wizard [data-nav="next"]');
  await page.click('.routepick__card:has(input[value="static"])');
  await page.click('.wizard [data-nav="next"]');
  await page.click('.wizard [data-nav="next"]');
  await page.waitForSelector(".cell[data-drive='ev']", { timeout: 5000 }).catch(() => fail("kein Elektroauto geladen"));

  // nearly empty, then the session
  await page.click('.gearbox__charge [data-control="charge-10"]');
  await page.click('.gearbox__charge [data-control="charge-open"]');
  await page.waitForSelector(".chargedlg[open] .chargep");
  await page.selectOption('.chargedlg select[data-control="charger"]', "sc-v3");
  const eta = await page.textContent('.chargedlg [data-o="eta80"]');
  await page.click('.chargedlg [data-control="charge-start"]');
  await page.waitForTimeout(1500);
  const live = await page.evaluate(() => ({
    pts: Number(document.querySelector(".chargedlg .chargep__curve")?.dataset.points ?? 0),
    kw: document.querySelector('.chargedlg [data-o="kw"]')?.textContent,
    state: document.querySelector(".chargedlg .chargep")?.dataset.state,
    dlg: (() => { const r = document.querySelector(".chargedlg").getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; })(),
    overflow: (() => { const f = document.querySelector(".chargedlg .routepick__form"); return f.scrollWidth - f.clientWidth; })(),
  }));
  await page.screenshot({ path: join(outDir, `smoke-${label}-ev-charging.png`) });
  if (!(live.pts >= 2) || !(num(live.kw) > 100) || live.state !== "charging") fail(`Ladekurve läuft nicht (${JSON.stringify(live)}, bis 80 %: ${eta})`);
  if (live.dlg.l < 0 || live.dlg.r > live.dlg.w + 0.5 || live.overflow > 1) fail(`Dialog passt nicht auf den Schirm (${JSON.stringify(live)})`);
  await page.click('.chargedlg [data-control="charge-ff"]');
  const done = await page.evaluate(() => ({
    soc: document.querySelector('.chargedlg [data-o="soc"]')?.textContent, t: document.querySelector('.chargedlg [data-o="t"]')?.textContent,
    kwh: document.querySelector('.chargedlg [data-o="kwh"]')?.textContent, eur: document.querySelector('.chargedlg [data-o="eur"]')?.textContent,
    state: document.querySelector(".chargedlg .chargep")?.dataset.state,
  }));
  if (done.state !== "done" || num(done.soc) !== 80 || !(num(done.t?.split(":")[0]) >= 20 && num(done.t?.split(":")[0]) <= 45) || !(num(done.kwh) > 50) || !(num(done.eur) > 20)) fail(`Vorspulen (${JSON.stringify(done)})`);
  await page.click('.chargedlg [data-control="charge-done"]');
  await page.waitForTimeout(300);
  const soc = await page.textContent('.gearbox__ev [data-o="soc"]');
  if (Math.abs(num(soc) - 80) > 1) fail(`Ladezustand nach dem Laden ${soc}`);
  console.log(`${label}: Laden Plaid V3 10 → 80 %: ${done.t}, ${done.kwh}, ${done.eur}`);

  // Furz-Modus: the button is there (setting on) and plays without errors
  const fart = page.locator('[data-control="ev-fart"]');
  if (!(await fart.isVisible())) fail("Pupsen-Knopf fehlt bei Furz-Modus an");
  else await fart.click();

  // Rainbow Road: five taps on the E-Tuner title, then the E-Tacho carries the rainbow
  const title = page.locator('#werkbank .evb [data-egg="rainbow"]');
  const toggled = !(await title.isVisible());
  if (toggled) await page.click(".bench-toggle");
  await title.scrollIntoViewIfNeeded();
  for (let i = 0; i < 5; i++) await title.click();
  if (toggled) await page.click(".bench-toggle");
  const on = await page.evaluate(() => JSON.parse(localStorage.getItem("pruefzelle.settings") ?? "{}").rainbowRoad);
  await page.selectOption('select[data-control="layout"]', "cockpit");
  await page.waitForSelector(".ck");
  await page.selectOption('select[data-control="ck-design"]', "etacho");
  await page.evaluate(() => document.querySelector(".ck")?.scrollIntoView({ block: "start" }));
  await page.mouse.click(2, 2);
  await page.keyboard.down("w");
  await page.waitForTimeout(900);
  const rb = await page.evaluate(() => ({ attr: document.querySelector(".ck")?.hasAttribute("data-rainbow"), overflow: document.documentElement.scrollWidth - innerWidth }));
  await page.screenshot({ path: join(outDir, `smoke-${label}-ev-rainbow.png`) });
  await page.keyboard.up("w");
  if (!on || !rb.attr) fail(`Rainbow Road schaltet nicht ein (${on}, ${JSON.stringify(rb)})`);
  if (rb.overflow > 0) fail(`horizontaler Überlauf ${rb.overflow} px`);
  await page.close();
}
