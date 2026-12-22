const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { statSync, existsSync, rmSync } = require("node:fs");
const path = require("node:path");
const { hash, modelSha, invoke } = require("./offline-qwen.cjs");

const tooling = path.resolve(__dirname, "..");
const artifact = path.resolve(tooling, "../dist/native-tests/qwen-ledger-event.json");

async function main([javaHome, gradleCache, python, model, cache]) {
  // A failed preflight must never leave yesterday's successful receipt available to the DB test.
  rmSync(artifact, { force: true });
  if (!javaHome || !gradleCache || !python || !model || !cache)
    throw new Error("Expected Java home, Gradle cache, Python, pinned model and local cache paths");
  if (statSync(model).size !== 347251840 || await hash(model) !== modelSha)
    throw new Error("Unexpected local model");
  const bridge = spawn("pwsh.exe", ["-NoProfile", "-NonInteractive", "-File",
    path.join(tooling, "test-notification-native.ps1"), "-JavaHome", javaHome,
    "-GradleCache", gradleCache, "-SyntheticQwenReplay"],
  { stdio:["pipe", "pipe", "inherit"], windowsHide:true });
  let calls = 0;
  let failure = false;
  const timer = setTimeout(() => { failure = true; bridge.kill(); }, 110_000);
  try {
    const exit = new Promise((resolve, reject) => {
      bridge.once("error", reject); bridge.once("close", resolve);
    });
    bridge.stdin.on("error", () => { failure = true; bridge.kill(); });
    createInterface({ input: bridge.stdout }).on("line", async line => {
      if (!line.startsWith("SYNTHETIC_PROMPT ")) return;
      try {
        if (++calls !== 1) throw new Error("More than one native model call");
        const prompt = Buffer.from(line.slice("SYNTHETIC_PROMPT ".length), "base64").toString("utf8");
        if (!prompt || prompt.length > 4096) throw new Error("Invalid native prompt");
        const result = await invoke(python, model, cache, prompt);
        if (result.runtime !== "0.20.0" || typeof result.text !== "string" || !result.text || result.text.length >= 2048)
          throw new Error("Invalid offline response");
        bridge.stdin.end(Buffer.from(result.text, "utf8").toString("base64") + "\n");
      } catch {
        failure = true;
        bridge.stdin.end("AA==\n");
      }
    });
    const code = await exit;
    if (failure || code !== 0 || calls !== 1 || !existsSync(artifact)) {
      throw new Error("Native synthetic replay failed; no request artifact retained");
    }
    console.log("PASS: pinned offline Qwen call 1; native validated request artifact ready");
  } finally { clearTimeout(timer); }
}

main(process.argv.slice(2)).catch(error => {
  process.exitCode = 1;
  rmSync(artifact, { force: true });
  console.error(error.message);
});
