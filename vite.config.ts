import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fpvjsAliases } from "./fpvjs-paths.mjs";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: fpvjsAliases(),
    // fpvjs source imports three and react: use the app's single copy.
    dedupe: ["three", "react", "react-dom", "maplibre-gl"],
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: { three: ["three"], maplibre: ["maplibre-gl"], react: ["react", "react-dom"] },
      },
    },
  },
  worker: { format: "es" },
});
