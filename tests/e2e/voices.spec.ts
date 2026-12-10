import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { mockGemini, seedKey, LECTURE } from "./mockGemini";

/** A tiny stand-in voice pack served at voices/. */
async function mockPack(page: Page) {
  const bodies: Record<string, Buffer> = { "a.onnx": Buffer.from("graph a"), "states/x.bin": Buffer.from("voice x") };
  const files = Object.entries(bodies).map(([name, b]) => ({
    name,
    bytes: b.length,
    sha256: createHash("sha256").update(b).digest("hex"),
  }));
  const manifest = { version: "e2e", files, totalBytes: 158_900_000, voices: [] };
  const asked: string[] = [];
  await page.route("**/voices/**", (route) => {
    const name = new URL(route.request().url()).pathname.split("/voices/")[1];
    asked.push(name);
    if (name === "manifest.json") return route.fulfill({ json: manifest });
    const b = bodies[name];
    return b ? route.fulfill({ body: b }) : route.fulfill({ status: 404 });
  });
  return asked;
}

async function startLesson(page: Page) {
  await seedKey(page);
  await mockGemini(page);
  const asked = await mockPack(page);
  await page.goto("./?speed=fast");
  await page.locator("[data-testid=tutor-card]").nth(2).click();
  await page.locator("input[type=file]").setInputFiles(LECTURE);
  await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
  await expect(page.locator("[data-testid=lesson-screen]")).toBeVisible();
  return asked;
}

const card = (page: Page) => page.locator("[data-testid=voice-card]");

test("the first lesson offers the natural voices; nothing downloads until the tap", async ({ page }) => {
  const asked = await startLesson(page);
  await expect(card(page)).toContainText("Κατέβασε τις φυσικές φωνές (≈159 MB, μία φορά). Καλύτερα με Wi-Fi.");
  expect(asked.filter((n) => n !== "manifest.json")).toEqual([]);
  await card(page).getByRole("button", { name: "Κατέβασμα φωνών" }).click();
  await expect(card(page)).toHaveCount(0);
  expect(asked).toContain("states/x.bin");
  await expect(page.locator("[data-testid=board]")).toContainText("Απομάκρυνση Αζώτου");

  await page.goto("./?speed=fast");
  await page.getByRole("button", { name: "Ρυθμίσεις" }).click();
  await expect(page.locator("[data-testid=voice-status]")).toHaveText("ενεργές");
  await page.getByRole("button", { name: "Διαγραφή φωνών" }).click();
  await expect(page.locator("[data-testid=voice-status]")).toHaveText("ανενεργές");
});

test("«Όχι τώρα» keeps the device voice, the lesson plays, and the card stays away", async ({ page }) => {
  const asked = await startLesson(page);
  await card(page).getByRole("button", { name: "Όχι τώρα" }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator("[data-testid=board]")).toContainText("Απομάκρυνση Αζώτου");
  await expect(page.locator("[data-testid=subtitle]")).not.toBeEmpty();
  expect(asked.filter((n) => n !== "manifest.json")).toEqual([]);
  await page.goto("./?speed=fast");
  await page.locator("[data-testid=tutor-card]").nth(0).click();
  await page.locator("input[type=file]").setInputFiles(LECTURE);
  await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
  await expect(page.locator("[data-testid=board]")).toContainText("Απομάκρυνση Αζώτου");
  await expect(card(page)).toHaveCount(0);
});
