import { defineConfig, devices } from "@playwright/test";

// E2E tests drive a real Chromium against the real API and snapshot.
// Local:   npx playwright test            (starts uvicorn on 8111 from the repo root)
// Remote:  BASE_URL=https://internet-headwaters.sumeer.net npx playwright test
const remote = process.env.BASE_URL;
const port = 8111;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 2,
  // Remote runs cross real networks: retry once, and Playwright reports any test that needed it as "flaky".
  retries: remote ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: remote ?? `http://127.0.0.1:${port}`,
    viewport: { width: 1512, height: 982 },
    acceptDownloads: true,
    launchOptions: { args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1512, height: 982 } } }],
  webServer: remote
    ? undefined
    : {
        command: `.venv/bin/uvicorn headwaters.api:app --host 127.0.0.1 --port ${port} --log-level warning`,
        cwd: "..",
        url: `http://127.0.0.1:${port}/api/meta`,
        reuseExistingServer: true,
        timeout: 60_000,
        env: { PYTHONPATH: "" },
      },
});
