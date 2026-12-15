import { defineConfig } from "@playwright/test";

/** End-to-end smoke tests against a production build (`pnpm build` first). WebGL runs on SwiftShader. */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  use: {
    baseURL: "http://localhost:4173/fpvonline/",
    viewport: { width: 1280, height: 720 },
    launchOptions: {
      ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    },
  },
  webServer: { command: "pnpm preview --port 4173 --strictPort", port: 4173, reuseExistingServer: true },
});
