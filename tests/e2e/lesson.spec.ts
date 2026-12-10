import { test, expect, type Page } from "@playwright/test";
import { mockGemini, seedKey, LECTURE, type GeminiCall } from "./mockGemini";

async function startLesson(page: Page): Promise<GeminiCall[]> {
  await seedKey(page);
  const calls = await mockGemini(page);
  await page.goto("./?speed=fast");
  await page.locator("[data-testid=tutor-card]").nth(2).click(); // Athena
  await page.locator("input[type=file]").setInputFiles(LECTURE);
  await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
  await expect(page.locator("[data-testid=lesson-screen]")).toBeVisible();
  return calls;
}

const board = (page: Page) => page.locator("[data-testid=board]");
const chat = (page: Page) => page.locator("[data-testid=chat]");
const send = async (page: Page, text: string) => {
  await page.getByLabel("Γράψε την απορία σου").fill(text);
  await page.getByRole("button", { name: "Αποστολή" }).click();
};

test("the lesson plays: handwriting on the board, subtitles, and a growing timeline", async ({ page }) => {
  await startLesson(page);
  await expect(board(page)).toContainText("Απομάκρυνση Αζώτου");
  await expect(board(page)).toContainText("NH₄⁺");
  await expect(page.locator("[data-testid=subtitle]")).not.toBeEmpty();
  await expect.poll(() => page.locator("[data-testid=timeline-chip]").count()).toBeGreaterThan(2);
  await expect(page.locator("[data-testid=timeline-chip].current")).toHaveCount(1);
});

test("the check question appears in the chat; a typed answer is graded and the next section plays", async ({ page }) => {
  await startLesson(page);
  await expect(chat(page)).toContainText("Σε ποια μορφή βρίσκεται κυρίως το άζωτο στα λύματα;");
  await send(page, "Ως αμμωνιακό άζωτο");
  await expect(chat(page)).toContainText("Ως αμμωνιακό άζωτο");
  await expect(chat(page)).toContainText("Μπράβο, σωστά!");
  await expect(board(page)).toContainText("Νιτροποίηση");
});

test("asking a question mid-lesson writes the answer on the board, then the lesson continues", async ({ page }) => {
  const calls = await startLesson(page);
  await expect(board(page)).toContainText("Απομάκρυνση Αζώτου");
  await page.getByRole("button", { name: "Παύση" }).click();
  await send(page, "Τι είναι ο ευτροφισμός;");
  await expect(board(page)).toContainText("Ευτροφισμός");
  expect(calls.some((c) => c.kind === "answer" && c.text.includes("Τι είναι ο ευτροφισμός;"))).toBe(true);
  await page.getByRole("button", { name: "Συνέχεια" }).click();
  await expect(chat(page)).toContainText("Σε ποια μορφή βρίσκεται");
});

test("tapping a board item opens the menu; «Πιο απλά» asks for a simpler explanation", async ({ page }) => {
  const calls = await startLesson(page);
  await expect(board(page)).toContainText("Απομάκρυνση Αζώτου");
  await page.locator("[data-testid=board] [data-id='s0-t']").click();
  await page.getByRole("button", { name: "Πιο απλά" }).click();
  await expect.poll(() => calls.filter((c) => c.kind === "answer" && c.text.includes("πιο απλά")).length).toBe(1);
  expect(calls.find((c) => c.kind === "answer" && c.text.includes("πιο απλά"))!.text).toContain("Απομάκρυνση Αζώτου");
});

test("writing with the pen and pressing «Έλεγξε» draws a red correction", async ({ page }) => {
  const calls = await startLesson(page);
  await expect(chat(page)).toContainText("Σε ποια μορφή");
  await page.getByRole("button", { name: "Στυλό" }).click();
  const box = (await page.locator("[data-testid=ink]").boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 140, { steps: 5 });
  await page.mouse.move(box.x + 260, box.y + 110, { steps: 5 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Έλεγξε" }).click();
  await expect(page.locator("[data-testid=board] .correction")).toHaveCount(1);
  const ink = calls.find((c) => c.kind === "ink")!;
  expect(ink.body.contents[0].parts.some((p: any) => p.inline_data?.mime_type === "image/png")).toBe(true);
  await expect(page.locator("[data-testid=board] .correction text")).toContainText("3x = 18 − 6");
});

test("«Έλεγξε» with an empty board asks you to write first", async ({ page }) => {
  await startLesson(page);
  await page.getByRole("button", { name: "Έλεγξε" }).click();
  await expect(page.getByText("Γράψε πρώτα κάτι στον πίνακα")).toBeVisible();
});

test("reloading mid-lesson resumes without generating section 1 again", async ({ page }) => {
  const calls = await startLesson(page);
  await expect(chat(page)).toContainText("Σε ποια μορφή");
  await page.reload();
  await page.getByRole("button", { name: "Συνέχεια" }).first().click();
  await expect(board(page)).toContainText("Απομάκρυνση Αζώτου");
  await expect(chat(page)).toContainText("Σε ποια μορφή");
  expect(calls.filter((c) => c.kind === "section0").length).toBe(1);
});

test("screenshot of the lesson board at 1280x800", async ({ page }) => {
  await startLesson(page);
  await expect(chat(page)).toContainText("Σε ποια μορφή");
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/lesson-landscape.png" });
});

test("the ⛶ button puts the lesson in full screen and back (a tab cannot do it on its own after a slow start)", async ({ page }) => {
  await startLesson(page);
  await page.getByRole("button", { name: "Πλήρης οθόνη" }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await page.getByRole("button", { name: "Έξοδος από πλήρη οθόνη" }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
});
