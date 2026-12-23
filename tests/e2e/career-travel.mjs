// Karriere (#199, review #201): going somewhere is a drive over the town map. The career tests that are about
// something else arrive at once: the trip's car is moved to the stop (the trip itself is tested in career3.mjs).
export async function arrive(page) {
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(200);
    const travel = await page.evaluate(() => document.querySelector(".career__drive")?.dataset.kind === "travel");
    if (!travel) return;
    await page.waitForSelector(".rhud", { timeout: 30000 });
    await page.waitForFunction(() => !!window.__pruefzelle?.drivetrain);
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const d = window.__pruefzelle.drivetrain;
      const left = Number(document.querySelector(".career__drive .rhud__main")?.textContent.replace(/\D/g, "") || 0);
      d.setPosition((d.state.positionM ?? 0) + left);
    });
    await page.waitForFunction(() => document.querySelector(".career__drive")?.dataset.kind !== "travel", null, { timeout: 15000 });
  }
}
