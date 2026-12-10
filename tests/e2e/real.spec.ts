import { test, expect, type Page } from "@playwright/test";
import { LECTURE } from "./mockGemini";

// Talks to the real Gemini API. Run with: REAL_GEMINI=1 npx playwright test tests/e2e/real.spec.ts --trace off
// The page gets a dummy key; the container's proxy injects the real one for generativelanguage.googleapis.com.
test.skip(!process.env.REAL_GEMINI, "set REAL_GEMINI=1 to run against the real Gemini API");
test.use({ proxy: { server: process.env.HTTPS_PROXY ?? "http://127.0.0.1:39601", bypass: "localhost,127.0.0.1" } });
test.setTimeout(15 * 60_000);

const GREEK = /[Ͱ-Ͽἀ-῿]{3,}/;
const board = (page: Page) => page.locator("[data-testid=board]");
const chat = (page: Page) => page.locator("[data-testid=chat]");
const banner = (page: Page) => page.locator(".error-banner");
const LONG = { timeout: 4 * 60_000 };

test("real Gemini: setup, lesson with Athena, a question, and Wolfie", async ({ page }) => {
  const t0 = Date.now();
  const log: { url: string; status: number; ms: number }[] = [];
  const started = new Map<string, number>();
  page.on("request", (r) => r.url().includes("generativelanguage") && started.set(r.url() + r.postData()?.length, Date.now()));
  page.on("response", (r) => {
    const req = r.request();
    if (!r.url().includes("generativelanguage")) return;
    const k = r.url() + req.postData()?.length;
    log.push({ url: r.url().replace(/\?.*$/, "").split("/").slice(-1)[0], status: r.status(), ms: Date.now() - (started.get(k) ?? Date.now()) });
  });
  page.on("console", (m) => m.type() === "error" && console.log("[console]", m.text()));

  // 1. setup with a dummy key
  await page.goto("./?speed=fast");
  await page.getByLabel("Κλειδί Gemini").fill("AIzaDummyKeyInjectedByProxy000000000000");
  await page.getByRole("button", { name: "Έλεγχος και συνέχεια" }).click();
  await expect(page.locator("[data-testid=hero]")).toBeVisible({ timeout: 60_000 });
  const model = await page.evaluate(() => localStorage.getItem("msb.model"));
  console.log("model:", model);

  // 2–3. upload the lecture and teach with Athena
  await page.locator("[data-testid=tutor-card]").nth(2).click();
  await page.locator("input[type=file]").setInputFiles(LECTURE);
  await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
  await expect(page.locator("[data-testid=lesson-screen]")).toBeVisible(LONG);
  console.log("plan ready after", Math.round((Date.now() - t0) / 1000), "s");

  // 4. section 0 plays to its check question
  await expect(board(page)).toContainText(GREEK, LONG);
  await expect(page.getByRole("button", { name: /Επόμενη ερώτηση/ })).toBeEnabled(LONG);
  await expect(banner(page)).toHaveCount(0);
  await page.screenshot({ path: "test-results/real-lesson-section0.png" });
  console.log("board text:", (await board(page).textContent())?.slice(0, 600));
  console.log("chat text:", (await chat(page).textContent())?.slice(0, 600));

  // answer the check question
  await page.getByLabel("Γράψε την απορία σου").fill("Ως αμμωνιακό άζωτο, NH4+.");
  await page.getByRole("button", { name: "Αποστολή" }).click();
  await expect.poll(async () => (await chat(page).locator(".bubble").count()), LONG).toBeGreaterThan(2);
  await expect(banner(page)).toHaveCount(0);

  // 5. a typed question mid-lesson
  const before = (await board(page).textContent())?.length ?? 0;
  const pause = page.getByRole("button", { name: "Παύση" });
  if (await pause.isEnabled()) await pause.click();
  await page.getByLabel("Γράψε την απορία σου").fill("Γιατί χρειάζεται οξυγόνο η νιτροποίηση;");
  await page.getByRole("button", { name: "Αποστολή" }).click();
  await expect.poll(async () => (await board(page).textContent())?.length ?? 0, LONG).toBeGreaterThan(before + 20);
  await expect(banner(page)).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "test-results/real-lesson-question.png" });
  const reqs = await page.locator(".lesson-meta").textContent();
  console.log("lesson meta:", reqs);

  // 6. Wolfie: one question, one answer
  await page.getByRole("button", { name: "Αρχική" }).click();
  await page.locator("[data-testid=tutor-card]").nth(6).click();
  await page.getByRole("button", { name: /Ξεκίνα με τον Wolfie/ }).click();
  await expect(page.locator("[data-testid=wolfie-screen]")).toBeVisible();
  const input = page.getByLabel("Γράψε την απορία σου");
  await expect(input).toBeEnabled(LONG);
  console.log("wolfie asks:", (await chat(page).textContent())?.slice(0, 400));
  await input.fill("Η νιτροποίηση είναι η μετατροπή του αμμωνιακού αζώτου σε νιτρικά από βακτήρια.");
  await page.getByRole("button", { name: "Αποστολή" }).click();
  await expect(board(page)).toContainText(GREEK, LONG);
  await expect(input).toBeEnabled(LONG);
  await expect(banner(page)).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "test-results/real-wolfie.png" });
  console.log("wolfie board:", (await board(page).textContent())?.slice(0, 400));

  console.log("requests:", JSON.stringify(log));
  console.log("total time:", Math.round((Date.now() - t0) / 1000), "s");
  expect(log.every((l) => l.status === 200)).toBe(true);
});
