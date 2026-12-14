import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
import base from "../core/playwright.config.js";

// Opt-in only. No runner in CI needs a connected personal phone.
const web = (Array.isArray(base.webServer) ? base.webServer : []).at(-1);
if (!web || process.env.TEST_DATABASE_URL !== "postgresql://postgres:postgres@127.0.0.1:5432/account_book_test" ||
    process.env.TEST_DATABASE_DISPOSABLE !== "true") throw new Error("Disposable device test only");
export default defineConfig({
  testDir: ".", testMatch: "cold-start.spec.ts", workers: 1, retries: 0, timeout: 240_000,
  reporter: "list", use: { trace: "off", screenshot: "off", video: "off" },
  webServer: { ...web, cwd: resolve("apps/web"), url: "https://127.0.0.1:3418/login",
    command: "node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3418 --experimental-https --experimental-https-key certificates/localhost-key.pem --experimental-https-cert certificates/localhost.pem",
    env: { ...web.env, APP_ORIGIN: "https://127.0.0.1:3418", NEXT_TELEMETRY_DISABLED: "1",
      DATABASE_URL: "postgresql://app_session_bff:account-book-e2e-only@127.0.0.1:5432/account_book_core_test" } },
});
