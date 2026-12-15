import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fpvjsAliases } from "./fpvjs-paths.mjs";

// The app lives at davidzarragakelly.com/fpvonline/: the personal site passes that path on to this project's own
// deployment (see vercel.json). Routes are after the "#", so nothing else depends on the sub-path.
const BASE = "/fpvonline/";

export default defineConfig({
  plugins: [react()],
  base: BASE,
  resolve: {
    alias: fpvjsAliases(),
    // fpvjs source imports three and react: use the app's single copy.
    dedupe: ["three", "react", "react-dom", "maplibre-gl"],
  },
  build: {
    target: "es2022",
    // dist/fpvonline/, so files sit at the same path here as on the personal site.
    outDir: "dist/fpvonline",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: { three: ["three"], maplibre: ["maplibre-gl"], react: ["react", "react-dom"] },
      },
    },
  },
  worker: { format: "es" },
});
