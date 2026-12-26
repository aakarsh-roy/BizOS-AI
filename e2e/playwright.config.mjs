import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const API = 8200, WEB = 3200, SITES = 8300;
const venv = "../backend/.venv/bin/python";
const python = process.env.PYTHON ?? (existsSync(venv) ? ".venv/bin/python" : "python");
const shared = { FRONTEND_URL: `http://localhost:${WEB}`, APP_URL: `http://localhost:${WEB}` };

export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${WEB}`, screenshot: "only-on-failure", trace: process.env.CI ? "on-first-retry" : "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // Visitors arrive with every browser. Set ALL_BROWSERS=1 after "npx playwright install webkit firefox".
    ...(process.env.ALL_BROWSERS
      ? [
          { name: "iphone", testMatch: "widget.spec.mjs", use: { ...devices["iPhone 15"] } },
          { name: "safari", testMatch: "widget.spec.mjs", use: { ...devices["Desktop Safari"] } },
          { name: "firefox", testMatch: "widget.spec.mjs", use: { ...devices["Desktop Firefox"] } },
        ]
      : []),
  ],
  webServer: [
    {
      command: `${python} -m app.testing.fresh_database && ${python} -m uvicorn app.main:app --port ${API} --no-access-log`,
      cwd: "../backend", url: `http://localhost:${API}/api/health/ready`, timeout: 90_000, reuseExistingServer: false, stdout: "ignore",
      env: {
        ...shared, ENVIRONMENT: "test", MONGODB_URI: process.env.MONGODB_URI ?? "mongodb://localhost:27017/?directConnection=true", DATABASE_NAME: "bizos_e2e",
        LLM_PROVIDER: "basic", EMBEDDING_PROVIDER: "hash", CRAWLER_ALLOW_PRIVATE: "true", BILLING_PROVIDER: "disabled", WIDGET_IP_PER_MINUTE: "500", WIDGET_SESSIONS_IP_PER_MINUTE: "500", LOG_LEVEL: "WARNING",
      },
    },
    { command: "npm start", cwd: "../frontend", url: `http://localhost:${WEB}/login`, timeout: 60_000, reuseExistingServer: false, env: { ...shared, PORT: String(WEB), HOSTNAME: "localhost", API_INTERNAL_URL: `http://localhost:${API}` } },
    { command: "node sites.mjs", url: `http://localhost:${SITES}/shop`, reuseExistingServer: false, env: { ...shared, SITES_PORT: String(SITES) } },
  ],
});
export const SITES_URL = `http://localhost:${SITES}`;
