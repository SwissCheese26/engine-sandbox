// E2E for the vehicle search (#153) and the E-Tuner's tyre index (#150), run from smoke.mjs.
// 1. "bmw" in the vehicle list: only BMW, grouped; no horizontal overflow, 44 px targets (360 px).
// 2. "Maximum" on the Plaid: the tyre's speed index covers the tuned Vmax.
const num = (t) => Number(String(t ?? "").replace(/\./g, "").match(/\d+/)?.[0] ?? NaN);

export async function pickChecks({ browser, base, failures, errors, label, viewport }) {
  const touch = viewport.width < 700;
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  const fail = (m) => failures.push(`${label}: Suche/Reifen: ${m}`);
  page.on("pageerror", (e) => errors.push(`${label}: pageerror (Suche): ${e.message}`));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(`${base}#sandbox`, { waitUntil: "load" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => !!window.__pruefzelle);

  // 1. search "bmw": every shown group and entry is a BMW
  const r = await page.evaluate(() => {
    const sel = document.querySelector('.vehicle [data-control="car"]');
    const q = sel.closest("label").previousElementSibling.querySelector(".pick__q");
    q.value = "bmw";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    return {
      groups: [...sel.querySelectorAll("optgroup")].map((g) => g.label),
      options: [...sel.querySelectorAll("optgroup option")].map((o) => o.textContent),
    };
  });
  if (!r.options.length || r.groups.some((g) => g !== "BMW") || r.options.some((o) => !/BMW/.test(o))) fail(`„bmw“ zeigt nicht nur BMW (${r.groups.join("|")})`);
  const ui = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    small: [...document.querySelectorAll(".pick__q, .pick__tab")].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 43.5).length,
  }));
  if (ui.overflow || ui.small) fail(`Suchfeld/Tabs: Überlauf ${ui.overflow}, zu kleine Ziele ${ui.small}`);

  // 2. Maximum on the Plaid
  await page.evaluate(() => {
    const sel = document.querySelector('.vehicle [data-control="car"]');
    const q = sel.closest("label").previousElementSibling.querySelector(".pick__q");
    q.value = "";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    sel.value = "ev-tesla-model-s-plaid";
    document.querySelector('.vehicle [data-control="load-car"]').click();
    const m = document.querySelector("select[data-control=mode]");
    if (m.value !== "vehicle") {
      m.value = "vehicle";
      m.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await page.waitForSelector('#werkbank.bench--ev .evb [data-tune=frontMotors]', { state: "attached" });
  await page.evaluate(() => document.querySelector('.evb [data-control="tune-max"]').click());
  await page.waitForTimeout(1500);
  const vmax = num(await page.textContent('.evb [data-o="vmax"]'));
  const rated = num(await page.textContent('.vehicle [data-out="tyre"]'));
  const index = await page.inputValue('.vehicle [data-control="speed-index"]');
  if (!(vmax > 300) || !(rated >= vmax) || index !== "(Y)") fail(`Maximum: Vmax ${vmax}, Reifen ${index} bis ${rated} km/h`);
  await page.close();
}
