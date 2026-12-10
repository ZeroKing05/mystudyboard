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

async function startLesson(page: Page, query = "?speed=fast") {
  await seedKey(page);
  await mockGemini(page);
  const asked = await mockPack(page);
  await page.goto(`./${query}`);
  await page.locator("[data-testid=tutor-card]").nth(2).click();
  await page.locator("input[type=file]").setInputFiles(LECTURE);
  await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
  await expect(page.locator("[data-testid=lesson-screen]")).toBeVisible();
  return asked;
}

const card = (page: Page) => page.locator("[data-testid=voice-card]");

test("the first lesson offers the natural voices; nothing downloads until the tap", async ({ page }) => {
  const asked = await startLesson(page);
  // the pack (158.9 MB) plus the speech engine (14.8 MB; with WebGPU also its own build, 28.7 MB)
  await expect(card(page)).toContainText(/Κατέβασε τις φυσικές φωνές \(≈(174|202) MB, μία φορά\)\. Καλύτερα με Wi-Fi\./);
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

test("after the download the voice worker starts; a pack it can't load leaves the device voice speaking", async ({ page }) => {
  const engine: string[] = [];
  page.on("request", (r) => void (r.url().endsWith(".wasm") && engine.push(r.url())));
  const workers: string[] = [];
  page.on("worker", (w) => void workers.push(w.url()));
  await startLesson(page, ""); // normal speed: the natural voice is off in fast test mode
  await expect(card(page)).toBeVisible();
  expect(engine).toEqual([]);
  await card(page).getByRole("button", { name: "Κατέβασμα φωνών" }).click();
  await expect(card(page)).toHaveCount(0, { timeout: 30_000 });
  expect(engine.length).toBeGreaterThanOrEqual(1);
  const downloaded = engine.length;
  await expect.poll(() => workers.some((u) => u.includes("worker"))).toBe(true);
  await expect(page.locator("[data-testid=board]")).toContainText("Απομάκρυνση Αζώτου", { timeout: 30_000 });

  // a new lesson with the (unloadable) pack already on the device: the lesson still starts and speaks
  await page.goto("./");
  await page.locator("[data-testid=tutor-card]").nth(0).click();
  await page.locator("input[type=file]").setInputFiles(LECTURE);
  await page.getByRole("button", { name: "Έναρξη μαθήματος" }).click();
  await expect(page.locator("[data-testid=board]")).toContainText("Απομάκρυνση Αζώτου", { timeout: 30_000 });
  // the lesson first waits for the worker to try the models (here it fails on the fake pack)
  await expect(page.locator("[data-testid=subtitle]")).not.toBeEmpty({ timeout: 30_000 });
  expect(engine).toHaveLength(downloaded); // the worker read the engine from the voice cache
});
