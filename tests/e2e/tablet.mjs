// Tablets (#193): touch screens between phone and PC, portrait and landscape (iPad mini, iPad Air, iPad, Galaxy Tab,
// iPad Pro). In the Prüfzelle and the Cockpit with a combustion car, an EV and a hybrid, with "Prüfstand und Ton" closed
// and open: no horizontal overflow, no two deck controls intersect, every deck button and select is ≥ 44 px, and the
// top-bar buttons stay on one line. Screenshots: smoke-tablet-<w>x<h>.png. Called from smoke.mjs.
import { join } from "node:path";
import { deckOverlaps } from "./deck.mjs";

export const TABLETS = [
  [768, 1024], [820, 1180], [810, 1080], [800, 1280],
  [1024, 768], [1180, 820], [1080, 810], [1280, 800],
  [1024, 1366],
];
const CARS = [["verbrenner", "car-vw-golf7-gti"], ["elektro", "ev-tesla-model-s-lr"], ["hybrid", "hy-toyota-prius-4"]];

const read = (page) => page.evaluate(() => {
  const vis = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 1;
  const out = [];
  const de = document.documentElement;
  if (!de.classList.contains("is-touch")) out.push("kein Touch-Layout (html.is-touch fehlt)");
  if (de.scrollWidth > de.clientWidth) out.push(`horizontaler Überlauf ${de.scrollWidth - de.clientWidth} px`);
  // every control in the bar, also the ones the shared overlap check leaves out (aux buttons, selects)
  const ctl = [...document.querySelectorAll(".deck :is(button, select, .pedal__track)")].filter(vis);
  for (const e of ctl) {
    const r = e.getBoundingClientRect();
    const k = e.dataset.control ?? e.className.split(" ")[0] ?? e.tagName;
    if (r.width < 43.5 || r.height < 43.5) out.push(`${k} kleiner als 44 px (${Math.round(r.width)}×${Math.round(r.height)})`);
  }
  for (let i = 0; i < ctl.length; i++) {
    for (let j = i + 1; j < ctl.length; j++) {
      const a = ctl[i], b = ctl[j];
      if (a.contains(b) || b.contains(a)) continue;
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
      const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (w > 0.5 && h > 0.5) out.push(`${a.dataset.control ?? a.className.split(" ")[0]} überdeckt ${b.dataset.control ?? b.className.split(" ")[0]}`);
    }
  }
  const top = [...document.querySelectorAll(".cell__top :is(a.btn, button, select)")].filter(vis).map((e) => e.getBoundingClientRect());
  if (top.length && Math.max(...top.map((r) => r.top)) - Math.min(...top.map((r) => r.top)) > 4) out.push("Kopfzeilen-Knöpfe nicht in einer Zeile");
  for (const r of top) if (r.height < 43.5) out.push(`Kopfzeilen-Knopf ${Math.round(r.height)} px hoch`);
  return out;
});

export async function tabletChecks({ browser, base, outDir, failures, errors }) {
  for (const [width, height] of TABLETS) {
    const label = `tablet ${width}×${height}`;
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    page.on("console", (m) => {
      if (m.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(`${m.text()} ${m.location()?.url ?? ""}`)) errors.push(`${label}: console.error: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`${label}: pageerror: ${e.message}`));
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    await page.goto(base, { waitUntil: "load" });
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("pruefzelle.settings", JSON.stringify({ sandboxIntro: false }));
    });
    await page.goto(`${base}#sandbox`, { waitUntil: "load" });
    if (await page.isVisible('.wizard[open] [data-pick="engine"]')) {
      await page.click('.wizard [data-pick="engine"]');
      if (await page.isVisible('.wizard[open] [data-nav="next"]')) await page.click('.wizard[open] [data-nav="next"]');
    }
    await page.waitForFunction(() => !!window.__pruefzelle);
    for (const [drive, car] of CARS) {
      await page.evaluate((v) => window.__pruefzelle.applyPendingSetup({ kind: "car", vehicleId: v, route: "static" }), car);
      await page.waitForTimeout(400);
      for (const view of ["pruefzelle", "cockpit"]) {
        await page.selectOption('select[data-control="layout"]', view);
        await page.waitForTimeout(150);
        for (const more of [false, true]) {
          if (more && !(await page.isVisible(".console__more"))) {
            failures.push(`${label} ${drive} ${view}: kein Knopf „Prüfstand und Ton“ (Desktop-Leiste statt Touch)`);
            continue;
          }
          if (more !== (await page.evaluate(() => document.querySelector(".deck").classList.contains("show-more")))) await page.click(".console__more");
          await page.waitForTimeout(100);
          const at = `${label} ${drive} ${view}${more ? " (Prüfstand und Ton offen)" : ""}`;
          for (const m of [...(await read(page)), ...(await deckOverlaps(page))]) failures.push(`${at}: ${m}`);
          if ((await page.evaluate(() => scrollY)) !== 0) failures.push(`${at}: Seite hat von selbst gescrollt`);
        }
        if (await page.evaluate(() => document.querySelector(".deck").classList.contains("show-more"))) await page.click(".console__more");
      }
    }
    await page.selectOption('select[data-control="layout"]', "pruefzelle");
    await page.screenshot({ path: join(outDir, `smoke-tablet-${width}x${height}.png`) });
    await page.close();
  }
}
