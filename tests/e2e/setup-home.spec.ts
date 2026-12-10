import { test, expect } from "@playwright/test";
import { mockGemini, seedKey, ERR, LECTURE } from "./mockGemini";

test.describe("setup", () => {
  test("no key shows setup; a bad key shows the Greek error", async ({ page }) => {
    await mockGemini(page, { models: [ERR.badKey] });
    await page.goto("./?speed=fast");
    await expect(page.getByRole("heading", { name: "Καλώς ήρθες στο MyStudyBoard" })).toBeVisible();
    await expect(page.getByText("aistudio.google.com/apikey")).toBeVisible();
    await page.getByLabel("Κλειδί Gemini").fill("wrong");
    await page.getByRole("button", { name: "Έλεγχος και συνέχεια" }).click();
    await expect(page.getByText("Το κλειδί Gemini δεν είναι σωστό.", { exact: false })).toBeVisible();
  });

  test("a valid key with trailing spaces proceeds to home and is stored trimmed", async ({ page }) => {
    await mockGemini(page);
    await page.goto("./?speed=fast");
    await page.getByLabel("Κλειδί Gemini").fill("  AIzaGOOD \n");
    await page.getByRole("button", { name: "Έλεγχος και συνέχεια" }).click();
    await expect(page.getByText("Διάλεξε τον καθηγητή σου")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("msb.geminiKey"))).toBe("AIzaGOOD");
    expect(await page.evaluate(() => localStorage.getItem("msb.model"))).toBe("gemini-3.5-flash-lite");
  });
});

test.describe("home", () => {
  test.beforeEach(async ({ page }) => {
    await seedKey(page);
  });

  test("shows 7 tutor cards with Greek taglines and marks the selected one", async ({ page }) => {
    await mockGemini(page);
    await page.goto("./?speed=fast");
    const cards = page.locator("[data-testid=tutor-card]");
    await expect(cards).toHaveCount(7);
    await expect(cards.nth(2)).toContainText("Athena");
    await expect(cards.nth(2)).toContainText("Επιστημονική και μεθοδική.");
    await cards.nth(2).click();
    await expect(cards.nth(2)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-testid=hero]")).toContainText("Athena");
  });

  test("uploading the lecture and pressing start sends exactly one PDF request and opens the lesson", async ({ page }) => {
    const calls = await mockGemini(page);
    await page.goto("./?speed=fast");
    await page.locator("[data-testid=tutor-card]").nth(2).click();
    await page.locator("input[type=file]").setInputFiles(LECTURE);
    await expect(page.getByText("lecture.pdf")).toBeVisible();
    await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
    await expect(page.locator("[data-testid=lesson-screen]")).toBeVisible();
    const gen = calls.filter((c) => c.kind === "plan");
    expect(gen.length).toBe(1);
    const parts = gen[0].body.contents[0].parts;
    expect(parts.some((p: any) => p.inline_data?.mime_type === "application/pdf")).toBe(true);
  });

  test("hitting the daily limit while preparing shows the Greek message", async ({ page }) => {
    await mockGemini(page, { plan: [ERR.perDay] });
    await page.goto("./?speed=fast");
    await page.locator("input[type=file]").setInputFiles(LECTURE);
    await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
    await expect(page.getByText("Έφτασες το δωρεάν όριο για σήμερα.", { exact: false })).toBeVisible();
    await expect(page.getByText("lecture.pdf")).toBeVisible();
  });

  test("a saved lesson appears in the list after returning home", async ({ page }) => {
    await mockGemini(page);
    await page.goto("./?speed=fast");
    await page.locator("input[type=file]").setInputFiles(LECTURE);
    await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
    await expect(page.locator("[data-testid=lesson-screen]")).toBeVisible();
    await page.getByRole("button", { name: "Αρχική" }).click();
    await expect(page.locator("[data-testid=lesson-row]")).toHaveCount(1);
    await expect(page.locator("[data-testid=lesson-row]")).toContainText("lecture");
  });

  test("screenshots at 1280x800 and 800x1280", async ({ page }) => {
    await mockGemini(page);
    await page.goto("./?speed=fast");
    await expect(page.getByText("Διάλεξε τον καθηγητή σου")).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: "test-results/home-landscape.png" });
    await page.setViewportSize({ width: 800, height: 1280 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: "test-results/home-portrait.png" });
  });
});
