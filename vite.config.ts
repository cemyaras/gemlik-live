import { defineConfig } from "vite";

// GitHub Pages serves this project from https://<user>.github.io/gemlik-live/
// Build stamp in Türkiye time (fixed UTC+3, no DST), computed once per Vite process.
const buildTime =
  new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 16).replace("T", " ") + " TRT";

export default defineConfig({
  base: "/gemlik-live/",
  define: {
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
});
