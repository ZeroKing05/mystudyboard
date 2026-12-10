import { test, expect } from "@playwright/test";

// Runs against `vite preview` (the built app): the dev server has no service worker.
test("manifest is linked and service worker registers", async ({ page, request }) => {
  await page.goto("./");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBeTruthy();
  const res = await request.get(new URL(href!, page.url()).toString());
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest.name).toBe("MyStudyBoard");
  expect(manifest.short_name).toBe("StudyBoard");
  expect(manifest.lang).toBe("el");
  expect(manifest.display).toBe("fullscreen");
  expect(manifest.orientation).toBe("landscape");
  expect(manifest.theme_color).toBe("#7B4FC9");
  expect(manifest.background_color).toBe("#FBF7EF");
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(
    expect.arrayContaining(["192x192", "512x512"]),
  );

  const scope = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.scope;
  });
  expect(scope).toContain("/mystudyboard/");

  // The service worker must never cache Gemini traffic.
  const sw = await request.get(new URL("sw.js", page.url()).toString());
  expect(sw.ok()).toBe(true);
  const swText = await sw.text();
  expect(swText).not.toContain("generativelanguage");
});
