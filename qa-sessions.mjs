import { mkdirSync, writeFileSync } from "node:fs";
// Local pilot only. One throwaway fan account per run, one test prediction and one locally rejected chat submission.
// These are task-completion checks in isolated browser contexts, not real user research.
import { chromium, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";

const origins = (
  process.env.TEST_URL || "http://127.0.0.1:3020,http://127.0.0.1:3021"
)
  .split(",")
  .map((x) => new URL(x));
assert.ok(
  origins.every((url) => ["localhost", "127.0.0.1"].includes(url.hostname)),
  "Use an isolated local pilot",
);
const email = randomUUID() + "@example.invalid";
const password = randomUUID();
const tabs = (p, name) => p.getByText(name, { exact: true }).first();
const live = async (p) => {
  await expect(p.locator(".live")).toContainText(/live/i, { timeout: 15000 });
  await expect(p.locator(".delivery").first()).toBeVisible({ timeout: 10000 });
  await expect(p.locator(".score")).toContainText(/\d+\s*\/\s*\d+/);
};
const login = async (p) => {
  await p.locator('[name="email"]').fill(email);
  await p.locator('[name="password"]').fill(password);
  await p.locator("form button").last().click();
  await expect(p.locator("header").getByText(/sign out/i)).toBeVisible();
};
const signupPath = "/signup",
  loginPath = "/login",
  match = "/match/demo";
const cases = [
  [
    "register fan and sign out",
    375,
    812,
    signupPath,
    async (p) => {
      await p.locator('[name="name"]').fill("QA mobile");
      await login(p);
      await live(p);
      await expect(p.locator('a[href="/admin"]')).toHaveCount(0);
      await p
        .getByText(/sign out/i)
        .first()
        .click();
      await expect(p.locator("header a[href='/login']")).toBeVisible();
    },
  ],
  [
    "narrow phone live feed",
    320,
    568,
    "/",
    async (p) => {
      await live(p);
      const incoming = p.waitForEvent("websocket", { timeout: 8000 });
      await p.reload();
      const socket = await incoming;
      await live(p);
      const seq = await p.evaluate(
        () => JSON.parse(localStorage.lastMatch).state.seq,
      );
      await p.waitForFunction(
        (prev) => JSON.parse(localStorage.lastMatch).state.seq > prev,
        seq,
        { timeout: 10000 },
      );
      assert.ok(!socket.isClosed());
    },
  ],
  [
    "guest discovers chat sign-in",
    360,
    720,
    match,
    async (p) => {
      await live(p);
      await tabs(p, "Fans").click();
      await expect(p.getByText(/Fan chat/i).first()).toBeVisible();
      await p.locator("main a[href='/login']").first().click();
      await expect(p.locator('[name="password"]')).toBeVisible();
    },
  ],
  [
    "signup rejects invalid email & short password",
    390,
    844,
    signupPath,
    async (p) => {
      await p.locator('[name="name"]').fill("QA");
      await p.locator('[name="email"]').fill("invalid");
      await p.locator('[name="password"]').fill("short");
      await p.locator("form button").last().click();
      await expect(p.locator("input:invalid")).toHaveCount(2);
    },
  ],
  [
    "keyboard scorecard navigation",
    1366,
    768,
    match,
    async (p) => {
      await live(p);
      for (let i = 0; i < 28; ++i) {
        await p.keyboard.press("Tab");
        if (
          await tabs(p, "Scorecard").evaluate(
            (el) => el === document.activeElement,
          )
        ) {
          await p.keyboard.press("Enter");
          break;
        }
      }
      await expect(p.getByText(/Bowling/).first()).toBeVisible();
      await expect(p.getByText(/Batter 1\b/).first()).toBeVisible();
    },
  ],
  [
    "grounded top scorer answer",
    412,
    915,
    match,
    async (p) => {
      await live(p);
      await tabs(p, "Ask").click();
      const input = p.locator("input[name='question']");
      await input.fill("Who is the top scorer?");
      const before = (await (await p.request.get("/api/matches")).json())[0]
        .state;
      await input.press("Enter");
      const reply = p.locator("form [role=status]").first();
      await expect(reply).toContainText(
        /Batter \d+.*\d+ runs|no batter has scored/i,
      );
      const answer = await reply.innerText();
      const { balls } = await (
        await p.request.get("/api/matches/demo/balls?since=" + before.seq)
      ).json();
      const candidates = [before, ...balls.map((b) => b.score)];
      assert.ok(
        candidates.some((s) => {
          const high = Math.max(...s.bat.map((b) => b.runs));
          if (!high) return /no batter has scored/i.test(answer);
          const m = answer.match(/Batter (\d+).*?\b(\d+) runs/i);
          return m && +m[2] === high && s.bat[+m[1] - 1]?.runs === high;
        }),
        "Top scorer must match a committed snapshot during the request",
      );
    },
  ],
  [
    "unavailable weather refused",
    1280,
    800,
    match,
    async (p) => {
      await live(p);
      await tabs(p, "Ask").click();
      const input = p.locator("input[name='question']");
      await input.fill("What is the weather?");
      await input.press("Enter");
      await expect(p.locator("form [role=status]").first()).toContainText(
        /match data|unavailable|can't|cannot/i,
      );
    },
  ],
  [
    "ranking route and return",
    768,
    1024,
    match,
    async (p) => {
      await live(p);
      await p.locator('header a[href="/leaderboard/demo"]').first().click();
      await expect(
        p.getByRole("heading", { name: /Leaderboard/i }),
      ).toBeVisible();
      await expect(p.locator("article").first()).toContainText(
        /\d+ pts|first prediction|no predictions/i,
      );
      await p.goBack();
      await live(p);
    },
  ],
  [
    "reduced motion highlights",
    393,
    852,
    match,
    async (p) => {
      await p.emulateMedia({ reducedMotion: "reduce" });
      await live(p);
      await p.locator(".studio").click();
      for (const type of ["Bowled", "Four", "Six"]) {
        await p
          .locator(".lab")
          .getByRole("button", { name: new RegExp("▷ " + type) })
          .click();
        await expect(p.locator(".movie canvas")).toHaveAttribute(
          "aria-label",
          new RegExp(type),
        );
        await expect(p.locator(".movie canvas")).toHaveAttribute(
          "width",
          "720",
        );
      }
    },
  ],
  [
    "private fork survives live updates",
    1024,
    768,
    match,
    async (p) => {
      await live(p);
      await expect(p.locator(".delivery").nth(2)).toBeVisible({
        timeout: 15000,
      });
      await p.locator(".studio").click();
      const before = await p.locator(".compare").innerText();
      const pick = p
        .locator(".experiment .swap button:enabled[aria-pressed=false]")
        .first();
      await pick.click();
      const changed = await p.locator(".compare").innerText();
      assert.notEqual(before, changed);
      const prev = await p.evaluate(
        () => JSON.parse(localStorage.lastMatch).state.seq,
      );
      await p.waitForFunction(
        (n) => JSON.parse(localStorage.lastMatch).state.seq > n,
        prev,
        { timeout: 10000 },
      );
      assert.equal(await p.locator(".compare").innerText(), changed);
    },
  ],
  [
    "offline reload & recovery",
    375,
    667,
    match,
    async (p) => {
      await live(p);
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await p.context().setOffline(true);
      await expect(p.locator(".live")).toContainText(/offline/i);
      await p.reload({ waitUntil: "domcontentloaded" });
      await expect(p.locator(".live")).toContainText(/offline/i);
      await tabs(p, "Scorecard").click();
      await expect(p.getByText(/Bowling/).first()).toBeVisible();
      await p.context().setOffline(false);
      await expect(p.locator(".live")).toContainText(/live/i, {
        timeout: 15000,
      });
    },
  ],
  [
    "landscape FX preference survives refresh",
    740,
    360,
    match,
    async (p) => {
      await live(p);
      const fx = p.getByRole("button", { name: /^FX /i });
      await fx.click();
      await p.reload();
      await live(p);
      await expect(fx).toHaveAttribute("aria-pressed", "false");
    },
  ],
  [
    "sign in and submit one prediction",
    414,
    896,
    loginPath,
    async (p) => {
      await login(p);
      await live(p);
      await tabs(p, "Fans").click();
      const choice = p.locator(".choices button").nth(1);
      await expect(choice).toBeEnabled({ timeout: 35000 });
      for (let tries = 0; tries < 2; tries++) {
        const response = p.waitForResponse(
          (r) =>
            r.url().endsWith("/predictions") && r.request().method() === "POST",
        );
        await choice.click();
        const result = await response;
        const status = result.status();
        if (status === 409 && tries === 0) {
          await p.reload();
          if (!p.url().includes("#fans")) await tabs(p, "Fans").click();
          await expect(choice).toBeEnabled({ timeout: 35000 });
          continue;
        }
        assert.equal(status, 200);
        const { innings, over, bucket } = result.request().postDataJSON();
        await p.waitForFunction(
          ({ innings, over, bucket }) =>
            localStorage[
              JSON.parse(localStorage.user).id + "@" + innings + "-" + over
            ] === bucket,
          { innings, over, bucket },
        );
        const after = (await (await p.request.get("/api/matches")).json())[0];
        if (after.open === innings + "-" + over)
          await expect(choice).toBeDisabled();
        break;
      }
    },
  ],
  [
    "fan sees blocked chat feedback",
    1536,
    864,
    loginPath,
    async (p) => {
      await login(p);
      await live(p);
      const field = p.locator("input[name=text]").first();
      await field.fill("spam");
      const response = p.waitForResponse(
        (r) => r.url().endsWith("/chat") && r.request().method() === "POST",
      );
      await field.press("Enter");
      assert.equal((await response).status(), 422);
      await expect(p.locator("form [role=status]").first()).toContainText(
        /blocked|rejected/i,
      );
    },
  ],
  [
    "guest cannot operate simulator",
    360,
    800,
    "/admin",
    async (p) => {
      const res = await p.request.post("/api/matches/demo/simulate", {
        data: { action: "invalid" },
      });
      assert.equal(res.status(), 401);
      await expect(p.locator("header")).toBeVisible();
      await expect(
        p.getByRole("button", { name: /^(pause|resume|step)$/i }),
      ).toHaveCount(0);
    },
  ],
  [
    "return after damaged saved session",
    430,
    932,
    match,
    async (p) => {
      await live(p);
      await p.evaluate(() => {
        localStorage.user = "broken";
        localStorage.lastMatch = "broken";
      });
      await p.reload();
      await live(p);
    },
  ],
  [
    "chat sign-in returns to Fans and sign-out propagates to second tab",
    390,
    844,
    match,
    async (p) => {
      await live(p);
      await tabs(p, "Fans").click();
      await p.locator("main a[href='/login']").first().click();
      await login(p);
      await expect(p.locator("main input[name=text]")).toBeVisible();
      const other = await p.context().newPage();
      await other.goto(match);
      await other
        .getByText(/sign out/i)
        .first()
        .click();
      await expect(p.locator("header a[href='/login']")).toBeVisible();
    },
  ],
];
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : "chromium",
  args: ["--disable-gpu"],
});
const outcomes = [];
async function run(i) {
  const [name, width, height, url, task] = cases[i];
  const baseURL = origins[i % origins.length].origin;
  const mobile = width <= 768;
  const context = await browser.newContext({
    baseURL,
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
  });
  const p = await context.newPage(),
    errors = [];
  p.setDefaultTimeout(10000);
  p.on("pageerror", (err) => errors.push(err.name));
  const row = {
    id: i + 1,
    session: name,
    viewport: width + "×" + height,
    gateway: new URL(baseURL).port,
  };
  try {
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await task(p);
    const layout = await p.evaluate(() => ({
      outer: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));
    assert.ok(
      layout.outer <= width + 1 && layout.inner <= width + 1,
      "Horizontal overflow " + JSON.stringify(layout),
    );
    assert.deepEqual(errors, []);
    row.ok = true;
  } catch (e) {
    row.ok = false;
    row.error = String(e.message)
      .replaceAll(password, "[hidden]")
      .replaceAll(email, "[account]")
      .replace(/\x1B\[[0-9;]*m/g, "")
      .slice(0, 380);
    row.pageErrors = errors;
  } finally {
    await context.close();
    console.log(JSON.stringify(row));
    outcomes.push(row);
  }
}
try {
  for (let i = 0; i < cases.length; i += 3)
    await Promise.all(cases.slice(i, i + 3).map((_, j) => run(i + j)));
} finally {
  await browser.close();
}
mkdirSync("release-artifacts", { recursive: true });
writeFileSync(
  "release-artifacts/qa-sessions.json",
  JSON.stringify(
    outcomes.sort((a, b) => a.id - b.id),
    null,
    2,
  ) + "\n",
);
const passed = outcomes.filter((row) => row.ok).length;
console.log(
  passed +
    "/" +
    cases.length +
    " automated task sessions completed successfully.",
);
if (passed !== cases.length) process.exitCode = 1;
