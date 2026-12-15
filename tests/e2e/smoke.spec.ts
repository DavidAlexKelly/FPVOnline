import { expect, test, type Page } from "@playwright/test";

const profile = JSON.stringify({
  version: 1,
  onboarded: true,
  settings: { pilotName: "E2E", view: "chase", sound: 0 },
  setup: { preset: "fiveInch" },
  bests: {},
  school: {},
  pilotId: "e2e0e2e0e2e0e2e0",
});

async function open(page: Page, path: string, onboarded = true) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (onboarded) await page.addInitScript((p) => localStorage.setItem("fpvonline.profile", p), profile);
  await page.goto(path);
  return errors;
}

test("first visit goes to onboarding", async ({ page }) => {
  const errors = await open(page, "./", false);
  await expect(page.getByText("Welcome to FPV")).toBeVisible();
  await page.getByText("Set up my radio").click();
  await expect(page.getByText("No radio yet")).toBeVisible();
  expect(errors).toEqual([]);
});

test("menu, school and settings render", async ({ page }) => {
  const errors = await open(page, "./");
  await expect(page.getByRole("button", { name: /Free flight/ })).toBeVisible();
  await page.getByRole("button", { name: /Flight school/ }).click();
  await expect(page.getByText("1 · First flights")).toBeVisible();
  await page.goto("./#/settings");
  await expect(page.getByText("Pilot name")).toBeVisible();
  await page.goto("./#/drone");
  await expect(page.getByText('5" race')).toBeVisible();
  expect(errors).toEqual([]);
});

test("free flight: arm, climb and reset with the keyboard", async ({ page }) => {
  const errors = await open(page, "./?debug#/free/field");
  await page.waitForFunction(() => "fpvonline" in window);
  await page.keyboard.press("Space");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(600);
  await page.keyboard.up("KeyW");
  await page.waitForFunction(
    () =>
      (window as unknown as { fpvonline: { session: { drone: { state: { position: number[] } } } } }).fpvonline.session
        .drone.state.position[2]! > 2,
  );
  await page.keyboard.down("KeyR");
  await page.waitForTimeout(200);
  await page.keyboard.up("KeyR");
  await page.waitForFunction(
    () =>
      (window as unknown as { fpvonline: { session: { drone: { state: { position: number[] } } } } }).fpvonline.session
        .drone.state.position[2]! < 0.5,
  );
  expect(errors).toEqual([]);
});

test("a full time trial ends on the results screen", async ({ page }) => {
  const errors = await open(page, "./?debug#/race/field/tree-slalom");
  await page.waitForFunction(() => "fpvonline" in window);
  await page.evaluate(() =>
    (window as unknown as { fpvonline: { autopilot(s: number): Promise<boolean> } }).fpvonline.autopilot(12),
  );
  await expect(page.getByText("First finish!")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the track editor places gates, bot-tests them and test-flies", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fpvonline.editorTutorial", "1"));
  const errors = await open(page, "./?debug#/create");
  await page.getByText("Figure 8").click();
  await expect(page.locator(".editor-gates .chip")).toHaveCount(7, { timeout: 20_000 });
  await page.getByRole("button", { name: "Bot test" }).click();
  await expect(page.getByText(/Fast bot: finished/)).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Test fly" }).click();
  await page.waitForFunction(() => "fpvonline" in window);
  await page.evaluate(() =>
    (window as unknown as { fpvonline: { autopilot(s: number): Promise<boolean> } }).fpvonline.autopilot(11),
  );
  await expect(page.getByText("First finish!")).toBeVisible({ timeout: 150_000 });
  expect(errors).toEqual([]);
});
