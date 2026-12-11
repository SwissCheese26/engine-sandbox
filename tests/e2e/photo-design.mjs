// Eigenes Design aus Foto (#158) at 390 px: a generated cluster picture (two dials, black faces, white print, red
// needles) is uploaded in the design picker; the review shows the derived colours (black face, red needle) and two
// dials, the live preview draws them. Saved, the design is in the picker and the cockpit shows it as a skin of
// "classic" with its tokens, the lamps (P, MIL), range, tank, extra gauges incl. gearbox oil and the cruise control,
// without overflow; the photo is neither stored nor shown in the cockpit. Rename and delete in the dialog.
// Screenshots: smoke-390-photo-review.png, smoke-390-photo-cockpit.png. Called from smoke.mjs.
import { join } from "node:path";

/** Draws the test cluster in the page and returns it as PNG bytes. */
async function testImage(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 220;
    const g = c.getContext("2d");
    g.fillStyle = "#222226";
    g.fillRect(0, 0, 480, 220);
    for (const cx of [120, 360]) {
      g.fillStyle = "#000";
      g.beginPath();
      g.arc(cx, 110, 92, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#f4f4f4";
      g.lineWidth = 5;
      g.stroke();
      g.lineWidth = 3;
      for (let k = 0; k <= 10; k++) {
        const a = Math.PI * (0.75 + 1.5 * (k / 10));
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 80, 110 + Math.sin(a) * 80);
        g.lineTo(cx + Math.cos(a) * 68, 110 + Math.sin(a) * 68);
        g.stroke();
      }
      g.strokeStyle = "#e8141c";
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(cx, 110);
      g.lineTo(cx + 55, 110 - 55);
      g.stroke();
    }
    return c.toDataURL("image/png").split(",")[1];
  });
  return Buffer.from(b64, "base64");
}

const hexRgb = (h) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));

export async function photoDesignChecks({ browser, base, outDir, failures, errors }) {
  const label = "390px";
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const fail = (m) => failures.push(`${label}: Design aus Foto: ${m}`);
  page.on("console", (m) => {
    if (m.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(`${m.text()} ${m.location()?.url ?? ""}`)) errors.push(`${label}: console.error (Design aus Foto): ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`${label}: pageerror (Design aus Foto): ${e.message}`));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(base, { waitUntil: "load" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("pruefzelle.settings", JSON.stringify({ layout: "cockpit", cockpitDesign: "classic", sandboxIntro: false }));
  });
  await page.goto(base + "#sandbox", { waitUntil: "load" });
  if (await page.isVisible('.wizard[open] [data-pick="engine"]')) {
    await page.click('.wizard [data-pick="engine"]');
    if (await page.isVisible('.wizard[open] [data-nav="next"]')) await page.click('.wizard[open] [data-nav="next"]');
  }
  await page.waitForFunction(() => !!window.__pruefzelle);
  await page.evaluate(() => window.__pruefzelle.applyPendingSetup({ kind: "car", vehicleId: "car-vw-golf7-gti", engineId: "ref-vw-ea888-gen3-chhb", route: "static" }));
  await page.waitForFunction(() => window.__pruefzelle.cfg.id === "ref-vw-ea888-gen3-chhb", null, { timeout: 5000 });
  await page.evaluate(() => {
    const e = document.querySelector('select[data-control="layout"]');
    if (e && e.value !== "cockpit") {
      e.value = "cockpit";
      e.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await page.click(".ck__extras > summary");
  for (const id of ["oilT", "gearOil"]) await page.check(`.ck__extras [data-gauge="${id}"]`);
  await page.click(".ck__extras > summary");

  // the picker entry opens the dialog; the picture goes in like a file the player chose
  await page.selectOption('select[data-control="ck-design"]', "photo");
  await page.waitForSelector("dialog.photodesign[open]", { timeout: 3000 });
  // a corrupt picture and a non-image are refused with their own message, no review
  const status = () => page.textContent("dialog.photodesign [data-out=status]");
  await page.setInputFiles("dialog.photodesign [data-in=file]", { name: "kaputt.png", mimeType: "image/png", buffer: Buffer.from("das ist kein PNG") });
  await page.waitForFunction(() => /nicht lesen/.test(document.querySelector("dialog.photodesign [data-out=status]").textContent), null, { timeout: 5000 }).catch(() => {});
  if (!/nicht lesen/.test(await status())) fail(`kaputtes Bild: „${await status()}“`);
  await page.setInputFiles("dialog.photodesign [data-in=file]", { name: "x.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  if (!/kein Bild/.test(await status())) fail(`Textdatei: „${await status()}“`);
  if (await page.isVisible("dialog.photodesign [data-out=review]")) fail("Prüfansicht nach kaputtem Bild offen");
  await page.setInputFiles("dialog.photodesign [data-in=file]", { name: "cluster.png", mimeType: "image/png", buffer: await testImage(page) });
  await page.waitForSelector("dialog.photodesign [data-out=review]:not([hidden])", { timeout: 5000 });
  await page.waitForTimeout(200);
  const rv = await page.evaluate(() => {
    const d = document.querySelector("dialog.photodesign");
    const c = (k) => d.querySelector(`[data-c=${k}]`).value;
    return {
      face: c("face"), needle: c("needle"), light: c("light"), housing: c("housing"),
      dials: d.querySelector("[data-f=dials]").value,
      preview: d.querySelectorAll("[data-out=preview] canvas").length,
      overflow: d.scrollWidth - d.clientWidth,
    };
  });
  const [fr, fg, fb] = hexRgb(rv.face);
  const [nr, ng, nb] = hexRgb(rv.needle);
  const [lr] = hexRgb(rv.light);
  if (fr + fg + fb > 60) fail(`Zifferblatt nicht schwarz (${rv.face})`);
  if (!(nr > 170 && ng < 80 && nb < 80)) fail(`Zeiger nicht rot (${rv.needle})`);
  if (lr < 200) fail(`Ziffern nicht hell (${rv.light})`);
  if (rv.dials !== "2") fail(`${rv.dials} statt 2 Rundinstrumente erkannt`);
  if (rv.preview !== 2) fail(`Vorschau zeigt ${rv.preview} Instrumente`);
  if (rv.overflow > 0) fail(`Dialog läuft über (${rv.overflow} px)`);
  await page.locator("dialog.photodesign").screenshot({ path: join(outDir, "smoke-390-photo-review.png") });
  await page.fill("dialog.photodesign [data-f=name]", "Testtacho");
  await page.click("dialog.photodesign [data-action=save]");
  await page.waitForFunction(() => !document.querySelector("dialog.photodesign[open]"));

  // drive: ignition, throttle, a gear, cruise lever held
  await page.mouse.click(2, 2);
  await page.keyboard.press("i");
  await page.keyboard.down("a");
  await page.waitForTimeout(800);
  await page.keyboard.up("a");
  await page.evaluate(() => {
    const d = window.__pruefzelle.gearbox.drivetrain;
    for (let i = 0; i < 8 && d.state.gear < 1; i++) d.shift(1);
  });
  await page.waitForTimeout(500);
  const ck = await page.evaluate(() => {
    const ck = document.querySelector(".stage__view .ck");
    const vis = (sel) => [...ck.querySelectorAll(sel)].some((e) => e.checkVisibility() && e.getBoundingClientRect().width > 0);
    const sel = document.querySelector('select[data-control="ck-design"]');
    const stored = localStorage.getItem("pruefzelle.customDesigns") ?? "";
    return {
      design: ck.dataset.design, skin: ck.dataset.skin, dials: ck.dataset.dials,
      needle: getComputedStyle(ck).getPropertyValue("--ck-needle").trim(),
      option: [...sel.options].find((o) => o.value === sel.value)?.textContent,
      park: vis('[data-lamp="park"]'), mil: vis('[data-lamp="engine"]'),
      range: vis('[data-ck="range-mini"], [data-ck="range-main"]'), tank: vis('.ck-mini[data-mini="tank"]'),
      gearOil: vis('.ck-pod[data-pod="gearOil"]'), cruise: vis(".ck__cruisectl > *"),
      dialsShown: [...ck.querySelectorAll(".ck__dial > .ck__tube > .dial")].filter((e) => e.checkVisibility()).length,
      img: ck.querySelectorAll("img").length,
      photoStored: /data:|base64|blob:/.test(stored), storedName: stored.includes("Testtacho"),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  const bad = [];
  if (!/^custom-/.test(ck.skin ?? "") || ck.design !== "classic" || ck.dials !== "2") bad.push(`Skin/Layout ${ck.skin}/${ck.design}/${ck.dials}`);
  if (ck.needle !== rv.needle) bad.push(`Zeigerfarbe ${ck.needle} statt ${rv.needle}`);
  if (ck.option !== "Testtacho") bad.push(`Auswahl zeigt ${ck.option}`);
  for (const k of ["park", "mil", "range", "tank", "gearOil", "cruise"]) if (!ck[k]) bad.push(`${k} nicht sichtbar`);
  if (ck.dialsShown !== 2) bad.push(`${ck.dialsShown} große Instrumente`);
  if (ck.img) bad.push("Bild im Cockpit");
  if (ck.photoStored || !ck.storedName) bad.push("Speicher enthält das Foto oder nicht das Design");
  if (ck.overflow > 0) bad.push(`horizontaler Überlauf ${ck.overflow} px`);
  if (bad.length) fail(bad.join(", "));
  await page.evaluate(() => document.querySelector(".stage__view .ck")?.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(150);
  await page.locator(".stage__view .ck").screenshot({ path: join(outDir, "smoke-390-photo-cockpit.png") });

  // one dial: the rev counter goes, the speedometer stays; then rename and delete in the dialog
  await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem("pruefzelle.customDesigns"));
    list[0].dials = 1;
    localStorage.setItem("pruefzelle.customDesigns", JSON.stringify(list));
  });
  await page.selectOption('select[data-control="ck-design"]', "photo");
  await page.waitForSelector("dialog.photodesign[open]");
  await page.fill("dialog.photodesign [data-rename]", "Umbenannt");
  await page.evaluate(() => document.querySelector("dialog.photodesign [data-rename]")?.dispatchEvent(new Event("change", { bubbles: true })));
  await page.waitForTimeout(250);
  const one = await page.evaluate(() => {
    const ck = document.querySelector(".stage__view .ck");
    return { dials: ck.dataset.dials, rpm: ck.querySelector(".ck__dial--rpm").checkVisibility(), names: [...document.querySelectorAll('select[data-control="ck-design"] option')].map((o) => o.textContent) };
  });
  if (one.dials !== "1" || one.rpm) fail(`1 Instrument: ${one.dials}, Drehzahlmesser sichtbar ${one.rpm}`);
  if (!one.names.includes("Umbenannt")) fail("Umbenennen kommt nicht in der Auswahl an");
  await page.click("dialog.photodesign [data-delete]");
  await page.click("dialog.photodesign button[type=submit]");
  await page.waitForTimeout(250);
  const gone = await page.evaluate(() => ({
    skin: document.querySelector(".stage__view .ck").dataset.skin,
    custom: [...document.querySelectorAll('select[data-control="ck-design"] option')].some((o) => o.value.startsWith("custom-")),
  }));
  if (gone.custom || gone.skin !== "classic") fail(`nach dem Löschen: ${JSON.stringify(gone)}`);
  console.log(`${label}: Design aus Foto geprüft (Blatt ${rv.face}, Zeiger ${rv.needle}, ${rv.dials} Instrumente)`);
  await page.close();
}
