import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

export default defineConfig({
  base: "/mystudyboard/",
  plugins: [preact()],
});
