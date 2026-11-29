// #175: on phones the page must not scroll by itself while driving. 390 px touch phone, scrolled part-way down in the
// Prüfzelle and the Cockpit, engine running, the finger holding the gas pedal (touch, as on a phone) for 30 s with the
// governor cutting in: window.scrollY and the content in the middle of the screen stay within ±2 px. Run from smoke.mjs.

// below the Getriebe-Pult (its notes come and go) and below the cockpit cluster (its captions grow with the values)
const RUNS = [["pruefzelle", "car-vw-golf7-gti", 3600], ["cockpit", "car-vw-golf7-gti", 3100], ["cockpit", "ev-tesla-model-s-lr", 900]];
const SECONDS = 30;

async function loadCar(page, id) {
  await page.evaluate((id) => {
    document.querySelector('.vehicle [data-control="car"]').value = id;
    document.querySelector('.vehicle [data-control="load-car"]').click();
    const m = document.querySelector("select[data-control=mode]");
    if (m.value !== "vehicle") {
      m.value = "vehicle";
      m.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, id);
  await page.waitForTimeout(400);
}

/** Page offset and the screen position of the element in the middle of the viewport (what the reader looks at). */
const probe = (page, mark) => page.evaluate((mark) => {
  if (mark) {
    document.querySelector("[data-scroll-mark]")?.removeAttribute("data-scroll-mark");
    let el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    // a block that is not in a sticky/fixed bar and not a live readout itself
    while (el && (el.closest(".deck, .cell__top") || el.getBoundingClientRect().height < 24)) el = el.parentElement;
    el?.setAttribute("data-scroll-mark", "");
  }
  const m = document.querySelector("[data-scroll-mark]");
  return { y: scrollY, top: m ? m.getBoundingClientRect().top : null, mark: m ? `${m.tagName.toLowerCase()}.${m.className}` : "" };
}, mark);

export async function scrollStableChecks({ browser, base, failures, errors }) {
  const label = "phone-390";
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.on("console", (m) => {
    if (m.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(`${m.text()} ${m.location()?.url ?? ""}`)) errors.push(`${label}: console.error (Scroll): ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`${label}: pageerror (Scroll): ${e.message}`));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(`${base}#sandbox`, { waitUntil: "load" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => !!window.__pruefzelle);
  const cdp = await page.context().newCDPSession(page);
  const pedal = async (down) => {
    const r = await page.locator(".pedal__track").boundingBox();
    await cdp.send("Input.dispatchTouchEvent", { type: down ? "touchStart" : "touchEnd", touchPoints: down ? [{ x: r.x + r.width / 2, y: r.y + 3 }] : [] });
  };
  for (const [view, car, y0] of RUNS) {
    await page.selectOption('select[data-control="layout"]', "pruefzelle");
    await loadCar(page, car);
    await page.selectOption('select[data-control="layout"]', view);
    // start (keys: I, hold A = starter / Ready), then drive with the finger only
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.click(2, 2);
    await page.keyboard.press("i");
    await page.keyboard.down("a");
    await page.waitForTimeout(1200);
    await page.keyboard.up("a");
    // the governor cuts in during the run: its note comes and goes
    await page.evaluate(() => window.__pruefzelle.gearbox.drivetrain.setSpeedLimit(120));
    await page.evaluate((y) => window.scrollTo(0, y), y0);
    await pedal(true);
    await page.waitForTimeout(1500);
    const start = await probe(page, true);
    let worst = { dy: 0, dTop: 0, t: 0 };
    for (let t = 0; t < SECONDS * 2; t++) {
      await page.waitForTimeout(500);
      const p = await probe(page, false);
      const dy = Math.abs(p.y - start.y);
      const dTop = start.top === null || p.top === null ? 0 : Math.abs(p.top - start.top);
      if (dy > worst.dy || dTop > worst.dTop) worst = { dy: Math.max(dy, worst.dy), dTop: Math.max(dTop, worst.dTop), t: (t + 1) / 2 };
    }
    await pedal(false);
    const kmh = await page.evaluate(() => window.__pruefzelle.gearbox.drivetrain.state.maxSpeedKmh);
    console.log(`${label}: ${view} ${car} scrollY ${start.y}, ${SECONDS} s Vollgas (Vmax ${Math.round(kmh)} km/h): Δy ${worst.dy} px, Inhalt (${start.mark}) Δ ${Math.round(worst.dTop)} px`);
    if (kmh < 110) failures.push(`${label}: Scroll ${view} ${car}: zu langsam gefahren (${Math.round(kmh)} km/h), Begrenzer nicht erreicht`);
    if (worst.dy > 2) failures.push(`${label}: Scroll ${view} ${car}: Seite scrollt von selbst (${worst.dy} px nach ${worst.t} s)`);
    if (worst.dTop > 2) failures.push(`${label}: Scroll ${view} ${car}: Inhalt in der Bildschirmmitte verschiebt sich (${Math.round(worst.dTop)} px nach ${worst.t} s)`);
  }
  await page.close();
}
