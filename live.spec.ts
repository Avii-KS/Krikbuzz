import { test, expect } from "@playwright/test";
test.use({
  launchOptions: {
    channel: process.platform === "win32" ? "msedge" : "chromium",
    args: ["--disable-gpu"],
  },
});
test("live centre, mobile and replay", async ({ page }) => {
  await page.goto(
    (process.env.TEST_URL || "http://127.0.0.1:3010") + "/match/demo",
  );
  await expect(page.locator(".delivery").first()).toBeVisible({
    timeout: 15000,
  });
  await page.getByText("Scorecard", { exact: true }).click();
  await expect(page.getByText("Bowling", { exact: false })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 750 });
  await page.getByText("Fans", { exact: true }).click();
  await expect(page.getByText("Fan chat")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(320);
  expect(
    await page.evaluate(async () => {
      const [m] = await (await fetch("/api/matches")).json();
      const since = m.state.seq - 1;
      return new Promise((resolve) => {
        const ws = new WebSocket(
          "ws://" + location.host + "/ws?matchId=demo&since=" + since,
        );
        ws.onmessage = (e) => {
          const b = JSON.parse(e.data);
          if (b.type === "ball") {
            ws.close();
            resolve(b.seq === since + 1);
          }
        };
      });
    }),
  ).toBe(true);
});

test("saved scorecard survives an offline reload", async ({
  page,
  context,
}) => {
  await page.goto(
    (process.env.TEST_URL || "http://127.0.0.1:3010") + "/match/demo",
  );
  await expect(page.locator(".delivery").first()).toBeVisible();
  // Deliveries can now hydrate from REST before the WebSocket finishes opening.
  // Establish the live connection before taking the browser offline.
  await expect(page.locator(".live")).toContainText("LIVE", { timeout: 15000 });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByText("OFFLINE · SAVED")).toBeVisible();
  await page.getByText("Scorecard", { exact: true }).click();
  await expect(page.getByText("Bowling", { exact: false })).toBeVisible();
  await context.setOffline(false);
  await page.waitForFunction(() => navigator.onLine);
  await expect(page.locator(".live")).toContainText("LIVE", { timeout: 15000 });
});

test("studio plays three clips and freezes the alternative score", async ({
  page,
}) => {
  await page.goto(
    (process.env.TEST_URL || "http://127.0.0.1:3010") + "/match/demo",
  );
  await expect(page.locator(".delivery").nth(1)).toBeVisible({
    timeout: 14000,
  });
  await page.getByRole("button", { name: /Replay studio/ }).click();
  for (const name of ["Bowled", "Four", "Six"]) {
    await page.getByRole("button", { name: "▷ " + name }).click();
    await expect(page.locator(".movie canvas")).toHaveAttribute(
      "aria-label",
      name + " animated cricket replay",
    );
    await expect(page.locator(".movie canvas")).toHaveAttribute("width", "720");
  }
  await page
    .locator(".experiment .swap button:enabled[aria-pressed=false]")
    .first()
    .click();
  const saved = await page.locator(".compare").innerText();
  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(3000);
  expect(await page.locator(".compare").innerText()).toBe(saved);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(320);
});
