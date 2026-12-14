import { defineConfig } from "vitest/config";
import { fpvjsAliases } from "./fpvjs-paths.mjs";

export default defineConfig({
  resolve: { alias: fpvjsAliases(), dedupe: ["three"] },
  test: {
    include: ["src/**/*.test.ts", "server/test/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
  },
});
