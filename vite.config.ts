import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { VitePWA } from "vite-plugin-pwa";
import { statSync } from "node:fs";

const ortBytes = (file: string) => statSync(`node_modules/onnxruntime-web/dist/${file}`).size;

export default defineConfig({
  base: "/mystudyboard/",
  // sizes of the ONNX Runtime wasm builds, shown as part of the voice download (src/voice/ortWasm.ts)
  define: {
    __ORT_WASM_BYTES__: JSON.stringify({
      wasm: ortBytes("ort-wasm-simd-threaded.wasm"),
      asyncify: ortBytes("ort-wasm-simd-threaded.asyncify.wasm"),
    }),
  },
  build: {
    rollupOptions: { input: { main: "index.html", voiceTest: "voice-test.html" } },
  },
  // the voice worker loads the onnxruntime-web build for its backend on demand
  worker: { format: "es" },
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
        // App shell, fonts, portraits and the pdf.js worker. The voice pack (voices/**) is never precached: it is
        // downloaded only when the user agrees and kept in its own cache (src/voice/pack.ts). The only runtime
        // cache is the ONNX Runtime wasm; Gemini requests (generativelanguage.googleapis.com) always go to the network.
        globPatterns: ["**/*.{js,mjs,css,html,png,webp,woff2,svg}"],
        globIgnores: ["voices/**"],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith(".wasm"),
            handler: "CacheFirst",
            options: { cacheName: "msb-ort", expiration: { maxEntries: 4 } },
          },
        ],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
