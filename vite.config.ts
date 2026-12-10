import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "/mystudyboard/",
  plugins: [
    preact(),
    VitePWA({
      strategies: "generateSW",
      registerType: "autoUpdate",
      injectRegister: "auto",
      includeAssets: ["icons/*.png", "portraits/*.webp"],
      manifest: {
        name: "MyStudyBoard",
        short_name: "StudyBoard",
        description: "Ο προσωπικός σου πίνακας μελέτης με καθηγήτριες AI.",
        lang: "el",
        display: "fullscreen",
        orientation: "landscape",
        theme_color: "#7B4FC9",
        background_color: "#FBF7EF",
        start_url: "/mystudyboard/",
        scope: "/mystudyboard/",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // App shell, fonts, portraits and the pdf.js worker. No runtime caching at all:
        // Gemini requests (generativelanguage.googleapis.com) always go to the network.
        globPatterns: ["**/*.{js,mjs,css,html,png,webp,woff2,svg}"],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
