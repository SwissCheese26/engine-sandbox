// E2E for #179, run from smoke.mjs at 390 px: the gear editor of p2 hybrids (real multi-speed gearbox: gear count,
// ratios, gearbox type, final drive reach the drivetrain and the hybrid), the Prius as an eCVT without gears, and the
// drive gauges (engine power, electric power, fuel and kWh consumption) in every cockpit design and the Prüfzelle.
import { join } from "node:path";

const DESIGNS = ["classic", "night-orange", "italian", "oldschool", "digital", "hud", "race", "motorrad", "truck", "etacho"];
const P2 = [["hy-bmw-330e-g20", "automatic", 8], ["hy-vw-golf-8-gte", "dsg", 6], ["hy-porsche-918-spyder", "dsg", 7], ["hy-ferrari-sf90", "dsg", 8]];
const DRIVE_PODS = ["icePower", "ePower", "fuelCons", "eCons"];
const CARS = [
  ["Verbrenner", "car-vw-golf7-gti", ["icePower", "fuelCons"], ["cons-now", "cons-trip", "flow"]],
  ["Elektro", "ev-tesla-model-s-lr", ["ePower", "eCons"], ["ev-kw", "ev-cons-now", "ev-cons"]],
  ["Hybrid", "hy-bmw-330e-g20", DRIVE_PODS, ["ev-kw", "hy-kw", "hy-cons-now", "hy-cons", "ev-cons-now", "ev-cons"]],
];

async function loadCar(page, id) {
  await page.selectOption('select[data-control="layout"]', "pruefzelle");
  await page.evaluate((id) => {
    const p = document.querySelector('.vehicle [data-control="car"]');
    p.value = id;
    document.querySelector('.vehicle [data-control="load-car"]').click();
    const m = document.querySelector("select[data-control=mode]");
    if (m.value !== "vehicle") {
      m.value = "vehicle";
      m.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, id);
  await page.waitForTimeout(400);
}

const gearState = (page) => page.evaluate(() => {
  const a = window.__pruefzelle;
  const d = a.gearbox.drivetrain;
  const sel = document.querySelector("[data-control=gearbox]");
  return {
    type: d.state.type, n: d.gearbox.ratios.length, fd: d.state.finalDrive, hyN: d.hybrid?.ratios?.length ?? 0, hyFd: d.hybrid?.finalDrive ?? 0,
    simN: a.evSim?.hy?.ratios?.length ?? 0, inputs: document.querySelectorAll("[data-out=gear-inputs] input").length,
    editor: document.querySelector(".gears__editor").checkVisibility(), fdRow: document.querySelector("[data-control=final-drive]").checkVisibility(),
    types: [...sel.options].filter((o) => !o.disabled).map((o) => o.value), label: sel.selectedOptions[0]?.textContent ?? "",
    msg: document.querySelector("[data-out=gear-msg]").textContent,
  };
});

export async function hybridGearChecks({ browser, base, outDir, failures, errors, label, viewport }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const fail = (m) => failures.push(`${label}: #179: ${m}`);
  page.on("pageerror", (e) => errors.push(`${label}: pageerror (#179): ${e.message}`));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(`${base}#sandbox`, { waitUntil: "load" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("pruefzelle.settings", JSON.stringify({ preset: "metric-ps", ckGauges: ["icePower", "ePower", "fuelCons", "eCons"] }));
  });
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => !!window.__pruefzelle);

  // --- gear editor of the p2 hybrids ---------------------------------------------------------------------------
  for (const [id, type, n] of P2) {
    await loadCar(page, id);
    const g = await gearState(page);
    if (g.type !== type || g.n !== n || g.inputs !== n || !g.editor) fail(`${id}: Getriebe ${g.type}, ${g.n} Gänge, ${g.inputs} Felder (erwartet ${type}, ${n})`);
    if (g.types.join() !== "dsg,automatic") fail(`${id}: Getriebearten ${g.types} (erwartet DSG und Automatik)`);
    if (!g.fdRow) fail(`${id}: Achsübersetzung nicht einstellbar`);
    await page.locator('select[data-control="gear-count"]').scrollIntoViewIfNeeded();
    await page.selectOption('select[data-control="gear-count"]', "5");
    await page.waitForTimeout(250);
    const c = await gearState(page);
    if (c.n !== 5 || c.hyN !== 5 || c.simN !== 5 || c.inputs !== 5 || c.msg) fail(`${id}: 5 Gänge nicht übernommen (Getriebe ${c.n}, Hybrid ${c.hyN}, Simulator ${c.simN}, „${c.msg}“)`);
    const other = type === "dsg" ? "automatic" : "dsg";
    await page.selectOption('select[data-control="gearbox"]', other);
    await page.evaluate(() => {
      const f = document.querySelector("[data-control=final-drive]");
      f.value = "3.5";
      f.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.waitForTimeout(250);
    const t = await gearState(page);
    if (t.type !== other || t.hyN !== t.n || Math.abs(t.hyFd - 3.5) > 1e-9 || Math.abs(t.fd - 3.5) > 1e-9) fail(`${id}: Getriebeart/Achse nicht übernommen (${JSON.stringify(t)})`);
  }
  await page.locator(".gears").screenshot({ path: join(outDir, `smoke-${label}-hybrid-gears.png`) });

  // --- Prius: eCVT, nothing to set -------------------------------------------------------------------------------
  await loadCar(page, "hy-toyota-prius-4");
  const e = await gearState(page);
  if (e.type !== "cvt" || e.types.join() !== "cvt" || !/eCVT/.test(e.label)) fail(`Prius: kein eCVT (${e.type}, ${e.types}, „${e.label}“)`);
  if (e.editor || e.fdRow) fail(`Prius: Gänge oder Achse einstellbar (Editor ${e.editor}, Achse ${e.fdRow})`);
  const note = await page.textContent("[data-out=traction-verdict]");
  if (!/eCVT/.test(note ?? "")) fail(`Prius: kein eCVT-Hinweis („${note}“)`);

  // --- drive gauges: Prüfzelle readouts and every cockpit design --------------------------------------------------
  for (const [kind, car, pods, meters] of CARS) {
    await loadCar(page, car);
    const shown = await page.evaluate(() => [...document.querySelectorAll(".instruments [data-meter]")]
      .filter((m) => m.checkVisibility({ visibilityProperty: true }))
      .map((m) => [m.dataset.meter, m.querySelector(".meter__unit")?.textContent ?? ""]));
    const ids = shown.map(([m]) => m);
    for (const m of meters) if (!ids.includes(m)) fail(`${kind}: Prüfzelle ohne Anzeige ${m} (${ids})`);
    for (const [m, unit] of shown) if (/kw$/.test(m) && unit !== "PS") fail(`${kind}: ${m} in ${unit} statt PS`);
    await page.selectOption('select[data-control="layout"]', "cockpit");
    for (const d of DESIGNS) {
      await page.selectOption('select[data-control="ck-design"]', d);
      await page.waitForTimeout(150);
      const r = await page.evaluate((all) => {
        const vis = all.filter((id) => [...document.querySelectorAll(`.ck [data-pod="${id}"]`)].some((p) => p.checkVisibility({ visibilityProperty: true })));
        const units = Object.fromEntries(all.map((id) => [id, [...document.querySelectorAll(`.ck [data-pod="${id}"] .ck-pod__unit`)].find((u) => u.checkVisibility())?.textContent ?? ""]));
        return { vis, units, over: document.documentElement.scrollWidth - window.innerWidth };
      }, DRIVE_PODS);
      if (r.vis.join() !== pods.join()) fail(`${kind}: ${d}: Zusatzinstrumente ${r.vis} (erwartet ${pods})`);
      for (const p of pods.filter((x) => x.endsWith("Power"))) if (r.units[p] !== "PS") fail(`${kind}: ${d}: ${p} in „${r.units[p]}“ statt PS`);
      if (r.over > 0) fail(`${kind}: ${d}: horizontaler Überlauf ${r.over} px`);
    }
    await page.locator(".ck__pods:visible").first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(outDir, `smoke-${label}-drive-gauges-${kind}.png`) });
  }
  await page.close();
}
