import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "vitest";

const cli = fileURLToPath(new URL("./private-beta-preflight.mjs", import.meta.url));

test("refuses an unscoped target before opening a database connection and never prints the URL", () => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli], {
    encoding: "utf8",
    env: {
      DATABASE_URL: "postgresql://app_bff_login:fixture-only-password@127.0.0.1:10/postgres?sslmode=verify-full",
      SUPABASE_URL: "https://betafixtureprojectxy.supabase.co",
    },
    timeout: 5000,
  });
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.equal(stderr.trim(), "PRIVATE_BETA_PREFLIGHT_FAILED target");
});
