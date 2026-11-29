// E2E, run from smoke.mjs:
// - #156: every wizard choice but "Weiter wie zuletzt" starts a new sandbox instance (menu → new car loads the new car,
//   run state reset); "Weiter wie zuletzt" resumes the old one.
// - the curve recorder (strip and sheet) is visible and drawn after revving for combustion, EV and hybrid, in the
//   Prüfzelle and the cockpit, with the peak power in PS on the sheet.
// - the Getriebe section (#113) is reachable from the Werkbank plate "Getriebe & Vmax" (Golf GTI), placed before
//   "Kühlung" like the EV's; the tank level of the vehicle survives a new instance.
import { join } from "node:path";

const STEPS = [
  // [label, wizard kind, vehicle id (null = own vehicle with defaults), route, expected carId ("" = own), ev, hybrid]
  ["Verbrenner", "car", "car-vw-golf7-gti", "flat", "car-vw-golf7-gti", false, false],
  ["Verbrenner → Elektro", "car", "ev-tesla-model-s-plaid", "hills", "ev-tesla-model-s-plaid", true, false],
  ["Elektro → Hybrid", "car", "hy-toyota-prius-4", "flat", "hy-toyota-prius-4", true, true],
  ["gleiches Auto, andere Strecke", "car", "hy-toyota-prius-4", "alps", "hy-toyota-prius-4", true, true],
  ["Bibliothek → eigenes Fahrzeug", "custom", null, "static", "", false, false],
];

async function pick(page, base, kind, id, route) {
  await page.goto(base + "#menu");
  await page.click('a.door[data-mode="sandbox"]');
  await page.click(`.wizard[open] [data-kind="${kind}"]`);
  if (id) await page.click(`.wizard[open] input[name="vehicle"][value="${id}"]`, { force: true });
  await page.click('.wizard[open] [data-nav="next"]');
  await page.click(`.wizard[open] input[name="route"][value="${route}"]`, { force: true });
  await page.click('.wizard[open] [data-nav="next"]');
  // Losfahren (step 4, the cheat sheet, is skipped once "Nicht mehr anzeigen" was ticked)
  if (await page.isVisible('.wizard[open] [data-nav="next"]')) await page.click('.wizard[open] [data-nav="next"]');
  await page.waitForFunction(() => location.hash === "#sandbox" && window.__pruefzelle && !window.__pruefzelle.isPaused, null, { timeout: 5000 });
  await page.waitForTimeout(600);
}

/** Ignition/Ready, starter, first gear (D), full throttle for a while. */
async function drive(page, ms = 2500) {
  await page.mouse.click(700, 5);
  await page.keyboard.press("i");
  await page.keyboard.down("a");
  await page.waitForTimeout(1200);
  await page.keyboard.up("a");
  await page.evaluate(() => {
    const d = window.__pruefzelle.gearbox.drivetrain;
    for (let i = 0; i < 8 && d.state.gear < 1; i++) d.shift(1);
  });
  await page.keyboard.down("w");
  await page.waitForTimeout(ms);
  await page.keyboard.up("w");
}

const state = (page) => page.evaluate(() => {
  const a = window.__pruefzelle;
  const d = a.gearbox.drivetrain;
  return { carId: a.gearbox.vehiclePanel.carId ?? "", ev: !!d.ev, hy: !!d.hybrid, kmh: d.state.speedKmh, posM: d.state.positionM ?? 0 };
});

/** Strip canvas visible and inked (torque/power pens are saturated red/blue, paper and grid are not). */
const recorderState = (page) => page.evaluate(() => {
  const rec = document.querySelector(".screen--sandbox .recorder");
  const strip = rec?.querySelector(".recorder__strip");
  const sheet = rec?.querySelector(".recorder__sheet");
  const ink = (c) => {
    if (!c || !c.width || !c.height) return 0;
    const px = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 70) n++;
    return n;
  };
  const vis = (e) => !!e && e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 50;
  return {
    visible: vis(rec) && vis(strip) && vis(sheet),
    stripInk: ink(strip),
    sheetInk: ink(sheet),
    legend: rec?.querySelector(".run--current .run__vals")?.textContent ?? "",
  };
});

export async function newInstanceChecks({ browser, base, outDir, failures, errors, label, viewport }) {
  const touch = viewport.width < 700;
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  const fail = (m) => failures.push(`${label}: Neue Instanz/Kurve: ${m}`);
  page.on("pageerror", (e) => errors.push(`${label}: pageerror (Neue Instanz/Kurve): ${e.message}`));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(base + "#menu", { waitUntil: "load" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("pruefzelle.settings", JSON.stringify({ sandboxIntro: false, preset: "metric-ps", layout: "pruefzelle" }));
  });
  await page.reload({ waitUntil: "load" });

  for (const [what, kind, id, route, carId, ev, hy] of STEPS) {
    await page.evaluate(() => (window.__oldApp = window.__pruefzelle ?? null));
    await pick(page, base, kind, id, route);
    const s = await state(page);
    const fresh = await page.evaluate(() => window.__pruefzelle !== window.__oldApp);
    if (!fresh) fail(`${what}: keine neue Sandbox-Instanz`);
    if (s.carId !== carId || s.ev !== ev || s.hy !== hy) fail(`${what}: falsches Fahrzeug geladen (${JSON.stringify(s)})`);
    if (s.kmh > 0.5 || s.posM > 1) fail(`${what}: Fahrzustand nicht zurückgesetzt (${JSON.stringify(s)})`);
    const disposed = await page.evaluate(() => !window.__oldApp || window.__oldApp.disposed === true);
    if (!disposed) fail(`${what}: alte Instanz nicht aufgeräumt`);
    await page.screenshot({ path: join(outDir, `new-instance-${label}-${carId || "own"}-${route}.png`) });

    // recorder after revving, in both layouts (the own vehicle repeats the combustion case)
    if (kind === "custom" || route === "alps") {
      await drive(page, 1500);
      continue;
    }
    const drive3 = ev ? (hy ? "Hybrid" : "Elektro") : "Verbrenner";
    await drive(page);
    for (const layout of ["pruefzelle", "cockpit"]) {
      await page.selectOption('select[data-control="layout"]', layout);
      await page.waitForTimeout(500);
      await page.locator(".screen--sandbox .recorder").scrollIntoViewIfNeeded();
      const r = await recorderState(page);
      if (!r.visible) fail(`${drive3}/${layout}: Kurvenschreiber nicht sichtbar`);
      if (r.stripInk < 50) fail(`${drive3}/${layout}: Papierstreifen ohne Kurve nach dem Gasgeben (${r.stripInk} px)`);
      if (r.sheetInk < 50) fail(`${drive3}/${layout}: Messbogen ohne Volllastkurve (${r.sheetInk} px)`);
      if (!/\d+\s*PS/.test(r.legend)) fail(`${drive3}/${layout}: keine PS auf dem Messbogen („${r.legend}“)`);
      await page.screenshot({ path: join(outDir, `curve-${label}-${drive3}-${layout}.png`) });
    }
    await page.selectOption('select[data-control="layout"]', "pruefzelle");
  }

  // "Weiter wie zuletzt" keeps the instance
  await page.evaluate(() => (window.__oldApp = window.__pruefzelle));
  await page.goto(base + "#menu");
  await page.click('a.door[data-mode="sandbox"]');
  await page.click('.wizard[open] [data-pick="resume"]');
  await page.waitForFunction(() => location.hash === "#sandbox" && !window.__pruefzelle.isPaused, null, { timeout: 5000 });
  if (!(await page.evaluate(() => window.__pruefzelle === window.__oldApp))) fail("„Weiter wie zuletzt“ startet eine neue Instanz");

  // Getriebe (#113): Golf GTI, Werkbank plate "Getriebe & Vmax" → gear ratio editor
  await pick(page, base, "car", "car-vw-golf7-gti", "flat");
  const toggle = page.locator(".bench-toggle");
  if (await toggle.isVisible() && (await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  const link = page.locator('.bench [data-action="show-gears"]');
  if (!(await link.isVisible())) fail("Golf GTI: Werkbank ohne „Zum Getriebe“");
  else {
    await link.click();
    await page.waitForTimeout(400);
    const g = await page.evaluate(() => {
      const ed = document.querySelector(".gears__editor");
      const inp = document.querySelectorAll('[data-out="gear-inputs"] input');
      const b = ed?.getBoundingClientRect();
      return { editor: !!ed?.checkVisibility({ visibilityProperty: true }), ratios: inp.length, inView: !!b && b.bottom > 0 && b.top < innerHeight };
    });
    if (!g.editor || g.ratios < 5 || !g.inView) fail(`Golf GTI: Gangübersetzungen nicht erreichbar (${JSON.stringify(g)})`);
    await page.screenshot({ path: join(outDir, `gears-${label}-golf-gti.png`) });
  }
  // same rule as the EV's "Getriebe und Vmax": the plate stands right before "Kühlung"
  const next = await page.evaluate(() => document.querySelector(".bench .plate--gearlink")?.nextElementSibling?.dataset.group);
  if (next !== "cooling") fail(`Getriebe & Vmax nicht vor Kühlung (${next})`);

  // the tank level is per vehicle as stored: 20 l in the Golf stays 20 l in the new instance with the Golf
  await page.evaluate(() => window.__pruefzelle.gearbox.drivetrain.tank.setLevel(20));
  await pick(page, base, "car", "car-vw-golf7-gti", "hills");
  const tankL = await page.evaluate(() => window.__pruefzelle.gearbox.drivetrain.tank.levelL);
  if (Math.abs(tankL - 20) > 0.5) fail(`Tankinhalt nicht übernommen (${tankL} l statt 20 l)`);
  await page.close();
}
