import { test, expect } from "@playwright/test";
import { mockGemini, seedKey, LECTURE } from "./mockGemini";

test("choosing Wolfie with a saved lesson: he asks, you answer, and he writes what you forgot", async ({ page }) => {
  await seedKey(page);
  const calls = await mockGemini(page);
  await page.goto("./?speed=fast");
  await page.locator("input[type=file]").setInputFiles(LECTURE);
  await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
  await expect(page.locator("[data-testid=lesson-screen]")).toBeVisible();
  await page.getByRole("button", { name: "Αρχική" }).click();

  await page.locator("[data-testid=tutor-card]").nth(6).click();
  await expect(page.locator("[data-testid=hero]")).toContainText("Σήμερα η δασκάλα είσαι εσύ!");
  await page.getByRole("button", { name: /Ξεκίνα με τον Wolfie/ }).click();

  await expect(page.locator("[data-testid=wolfie-screen]")).toBeVisible();
  await expect(page.getByText("Wolfie – Έλεγχος Κατανόησης")).toBeVisible();
  const chat = page.locator("[data-testid=chat]");
  await expect(chat).toContainText("Μπορείς να μου εξηγήσεις τι είναι η νιτροποίηση");
  await page.getByLabel("Γράψε την απορία σου").fill("Είναι η μετατροπή του αμμωνιακού αζώτου σε νιτρικά.");
  await page.getByRole("button", { name: "Αποστολή" }).click();
  await expect(page.locator("[data-testid=board]")).toContainText("Ξέχασες:");
  await expect(chat).toContainText("Πολύ ωραία!");
  await expect(chat).toContainText("Τι γίνεται στην απονιτροποίηση;");
  expect(calls.filter((c) => c.kind === "wolfieFeedback").length).toBe(1);
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/wolfie-landscape.png" });
});
