import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import setup from "../core/setup.js";

// Invoked from the repo root. The BFF must close its pool before fixture cleanup.
const cleanup=await setup(true);
try {
  process.exitCode=await new Promise<number>((ok,fail)=>{
    const child=spawn(process.execPath,[fileURLToPath(new URL("../node_modules/@playwright/test/cli.js",import.meta.url)),
      "test","--config","tests/e2e/reminder-device/playwright.config.ts"],{stdio:"inherit",windowsHide:true});
    child.once("error",fail);child.once("exit",code=>ok(code ?? 1));
  });
} finally { await cleanup(); }
