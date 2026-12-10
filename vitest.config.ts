import { defineConfig } from "vitest/config";

export default defineConfig({
  define: { __ORT_WASM_BYTES__: JSON.stringify({ wasm: 1, asyncify: 1 }) },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.ts"],
  },
});
