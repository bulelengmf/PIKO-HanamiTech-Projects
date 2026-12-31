import { defineConfig } from "@playwright/test";
import { browserTestOrigin } from "./scripts/cloud-target.mjs";

const origin = browserTestOrigin(process.env);
const port = new URL(origin).port || "80";

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: origin,
    browserName: "chromium",
    launchOptions: {
      executablePath: process.env.PIKO_CHROMIUM_PATH || "/usr/bin/chromium",
    },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `npm run start -- --port ${port}`,
    url: origin + "/login",
    env: { APP_BASE_URL: origin },
    reuseExistingServer: !process.env.CI,
  },
});
