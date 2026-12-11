// Cockpit on phones (#172): every design with a combustion car, an EV and a hybrid at 360/390/430 px. The full-row
// blocks (small instruments, centre display) fill ≥ 90 % of the cluster width, the speed is shown, nothing overflows,
// and the speedometer is as bright as the rev counter (effective CSS opacity/filter and the brightest pixels), also on
// the engine dyno. Screenshots: smoke-<width>-width-<drive>-<design>.png. Called from smoke.mjs.
import { join } from "node:path";

const CARS = [["verbrenner", "car-vw-golf7-gti"], ["elektro", "ev-tesla-model-s-lr"], ["hybrid", "hy-toyota-prius-4"]];

async function loadCar(page, id, mode) {
  await page.selectOption('select[data-control="layout"]', "pruefzelle");
  await page.evaluate(([id, mode]) => {
    document.querySelector('.vehicle [data-control="car"]').value = id;
    document.querySelector('.vehicle [data-control="load-car"]').click();
    const m = document.querySelector("select[data-control=mode]");
    if (m.value !== mode) {
      m.value = mode;
      m.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, [id, mode]);
  await page.waitForTimeout(300);
  await page.selectOption('select[data-control="layout"]', "cockpit");
}

/** Brightest 0.5 % of the pixels of each main dial, from a screenshot decoded in the page (no PNG library). */
async function dialPeaks(page) {
  const out = {};
  for (const k of ["speed", "rpm"]) {
    const loc = page.locator(`.stage__view .ck__dial--${k} .dial:not(.dial--small)`);
    if (!(await loc.count()) || !(await loc.isVisible())) continue;
    const png = (await loc.screenshot()).toString("base64");
    out[k] = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const lum = [];
      for (let i = 0; i < d.length; i += 4) lum.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
      lum.sort((a, b) => b - a);
      return lum[Math.floor(lum.length * 0.005)];
    }, png);
  }
  return out;
}

const read = (page) => page.evaluate(() => {
  const ck = document.querySelector(".stage__view .ck");
  const cs = getComputedStyle(ck);
  const inner = ck.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const vis = (e) => !!e && e.checkVisibility() && e.getBoundingClientRect().width > 0;
  const left = ck.getBoundingClientRect().left + ck.clientLeft + parseFloat(cs.paddingLeft);
  // the cluster's content: main dials, small instruments, centre display, race display, selectable fields
  const boxes = [...ck.querySelectorAll(".ck__dial > .dial:not(.dial--small), .ck__minis, .ck__mfd, .rd, .ck__fields")]
    .filter(vis).map((e) => [e.className.split(" ")[0], e.getBoundingClientRect()]);
  const l = Math.min(...boxes.map(([, r]) => r.left));
  const r = Math.max(...boxes.map(([, r]) => r.right));
  // a block that hugs one side leaves an empty half (#172); a centred narrower one (Ingolstadt Rot's display) does not
  const lopsided = boxes.filter(([, b]) => Math.abs((b.left - left) - (left + inner - b.right)) > 0.2 * inner)
    .map(([n, b]) => `${n} ${Math.round(b.left - left)}|${Math.round(left + inner - b.right)} px`);
  // effective opacity and filters from the dial up to the cluster
  const look = (e) => {
    let op = 1;
    const f = [];
    for (let n = e; n && n !== ck.parentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      op *= parseFloat(s.opacity);
      if (s.filter !== "none") f.push(s.filter);
    }
    return `${op.toFixed(3)}|${f.join(" ")}`;
  };
  const dial = (k) => ck.querySelector(`.ck__dial--${k} .dial:not(.dial--small)`);
  const shown = (k) => vis(dial(k));
  return {
    design: ck.dataset.design, skin: ck.dataset.skin, cover: (r - l) / inner, lopsided,
    speedShown: shown("speed") || vis(ck.querySelector(".ck__speed")) || vis(ck.querySelector(".rd__cell--speed")),
    looks: shown("speed") && shown("rpm") ? [look(dial("speed")), look(dial("rpm"))] : null,
    ckOverflow: ck.scrollWidth - ck.clientWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});

export async function cockpitWidthChecks({ browser, base, outDir, failures, errors }) {
  for (const width of [360, 390, 430]) {
    const label = `${width}px`;
    const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const fail = (m) => failures.push(`${label}: Cockpit-Breite: ${m}`);
    page.on("console", (m) => {
      if (m.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(`${m.text()} ${m.location()?.url ?? ""}`)) errors.push(`${label}: console.error (Cockpit-Breite): ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`${label}: pageerror (Cockpit-Breite): ${e.message}`));
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    await page.goto(`${base}#sandbox`, { waitUntil: "load" });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => !!window.__pruefzelle);
    // the combustion car also on the engine dyno ("Frei hochdrehen"), where the speedometer has no speed
    for (const [drive, car, mode] of [...CARS.map(([d, c]) => [d, c, "vehicle"]), ["motorpruefstand", CARS[0][1], "free"]]) {
      await loadCar(page, car, mode);
      const designs = await page.$$eval('select[data-control="ck-design"] option', (o) => o.map((x) => x.value).filter((v) => v !== "photo"));
      for (const d of designs) {
        await page.selectOption('select[data-control="ck-design"]', d);
        await page.waitForTimeout(150);
        const r = await read(page);
        const at = `${drive} ${d} (${r.design}/${r.skin})`;
        if (!(r.cover >= 0.9)) fail(`${at}: Inhalt nur ${Math.round(r.cover * 100)} % der Breite`);
        for (const m of r.lopsided) fail(`${at}: einseitig leer: ${m}`);
        if (!r.speedShown) fail(`${at}: kein Tempo sichtbar`);
        if (r.ckOverflow > 1 || r.overflow > 0) fail(`${at}: Überlauf ${r.ckOverflow}/${r.overflow} px`);
        if (r.looks && r.looks[0] !== r.looks[1]) fail(`${at}: Tacho ${r.looks[0]} ≠ Drehzahlmesser ${r.looks[1]}`);
        if (r.looks && drive !== "elektro") {
          const p = await dialPeaks(page);
          if (p.speed < 0.85 * p.rpm) fail(`${at}: Tacho dunkler (Spitzenhelligkeit ${Math.round(p.speed)} gegen ${Math.round(p.rpm)})`);
        }
        if (width === 390 && (d === "etacho" || d === "ingolstadt-red")) await page.locator(".stage__view .ck").screenshot({ path: join(outDir, `smoke-${width}-width-${drive}-${d}.png`) });
      }
    }
    await page.close();
  }
}
