import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    hasTouch: true,
    trace: "off",
  },
  projects: [
    {
      name: "dev",
      testIgnore: /pwa\.spec\.ts/,
      use: { baseURL: "http://localhost:5199/mystudyboard/" },
    },
    {
      name: "preview",
      testMatch: /pwa\.spec\.ts/,
      use: { baseURL: "http://localhost:5200/mystudyboard/" },
    },
  ],
  webServer: [
    {
      command: "npx vite --port 5199 --strictPort",
      url: "http://localhost:5199/mystudyboard/",
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: "npx vite build && npx vite preview --port 5200 --strictPort",
      url: "http://localhost:5200/mystudyboard/",
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
