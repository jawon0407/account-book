import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";

import { readGitBlobBatch } from "./git-blob-batch.mjs";

const limit = 5 * 1024 * 1024;
const entry = (id = 1) => ({ objectId: id.toString(16).padStart(40, "0"), path: `file-${id}.bin` });
const header = (item, size) => `${item.objectId} blob ${size}\n`;
const frame = (item, bytes) => Buffer.concat([Buffer.from(header(item, bytes.length)), bytes, Buffer.from("\n")]);

/** 실제 child_process 경계에서 Git의 출력만 제어하고 시험 후 원래 함수를 복원한다. */
function mockGit(t, respond) {
  const calls = [];
  t.mock.method(childProcess, "spawnSync", (command, args, options) => {
    calls.push({ command, args, options });
    assert.equal(command, "git");
    assert.equal(args[0], "--no-replace-objects");
    assert.equal(args[1], "cat-file");
    assert.equal(options.maxBuffer, limit + 1024 * 1024);
    assert.ok(!Object.keys(options.env).some(key => /^(github_token|gh_token)$/iu.test(key)));
    return respond(args[2], options.input, calls.length);
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  return calls;
}
const ok = stdout => ({ status: 0, stdout: Buffer.from(stdout) });

test("batch preserves empty and binary blobs including header-like bytes without path input", t => {
  const entries = [entry(1), { ...entry(2), path: "line\nwith\ttab" }];
  const values = [Buffer.alloc(0), Buffer.from([0, 10, 255, 13, 32, 65])];
  const calls = mockGit(t, (mode, input) => {
    assert.equal(input, entries.map(item => item.objectId).join("\n") + "\n");
    return ok(mode === "--batch-check"
      ? entries.map((item, i) => header(item, values[i].length)).join("")
      : Buffer.concat(entries.map((item, i) => frame(item, values[i]))));
  });
  const result = readGitBlobBatch("owned-fixture", entries);
  assert.equal(calls.length, 2);
  entries.forEach((item, i) => assert.deepEqual(result.get(item.objectId), values[i]));
});

test("513 objects use four processes instead of two processes per object", t => {
  const entries = Array.from({ length: 513 }, (_, i) => entry(i + 1));
  const calls = mockGit(t, (mode, input) => {
    const ids = input.trim().split("\n");
    assert.ok(ids.length <= 512);
    return ok(ids.map(objectId => header({ objectId }, 1) + (mode === "--batch" ? "x\n" : "")).join(""));
  });
  const result = readGitBlobBatch("owned-fixture", entries);
  assert.equal(result.size, 513);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.map(call => call.args[2]), ["--batch-check", "--batch", "--batch-check", "--batch"]);
});

test("content batches respect the byte budget and accept exactly 5 MiB", t => {
  const entries = [entry(1), entry(2)], values = [Buffer.alloc(limit, 0x41), Buffer.from("b")];
  const calls = mockGit(t, (mode, input) => {
    if (mode === "--batch-check") return ok(entries.map((item, i) => header(item, values[i].length)).join(""));
    const index = entries.findIndex(item => input === `${item.objectId}\n`);
    assert.notEqual(index, -1);
    return ok(frame(entries[index], values[index]));
  });
  const result = readGitBlobBatch("owned-fixture", entries);
  assert.equal(calls.length, 3);
  assert.deepEqual(result.get(entries[0].objectId), values[0]);
  assert.deepEqual(result.get(entries[1].objectId), values[1]);
});

test("oversized metadata rejects the entire batch before reading any content", t => {
  const entries = [entry(1), entry(2)];
  const calls = mockGit(t, mode => {
    assert.equal(mode, "--batch-check");
    return ok(header(entries[0], 1) + header(entries[1], limit + 1));
  });
  assert.throws(() => readGitBlobBatch("owned-fixture", entries), { code: "BLOB_REVIEW_REQUIRED" });
  assert.equal(calls.length, 1);
});

for (const [name, output] of [
  ["missing", `${entry().objectId} missing\n`],
  ["wrong ID", header(entry(2), 1)],
  ["wrong type", `${entry().objectId} tree 1\n`],
  ["negative", `${entry().objectId} blob -1\n`],
  ["partial integer", `${entry().objectId} blob 1x\n`],
  ["extra row", header(entry(), 1) + header(entry(), 1)],
  ["missing newline", header(entry(), 1).trim()],
]) {
  test(`metadata fails closed on ${name}`, t => {
    const calls = mockGit(t, () => ok(output));
    assert.throws(() => readGitBlobBatch("owned-fixture", [entry()]), { code: "GIT_READ_FAILED" });
    assert.equal(calls.length, 1);
  });
}

for (const [name, output] of [
  ["truncated content", header(entry(), 2) + "a"],
  ["changed size", header(entry(), 1) + "a\n"],
  ["wrong ID", header(entry(2), 2) + "ab\n"],
  ["bad separator", header(entry(), 2) + "abX"],
  ["trailing bytes", header(entry(), 2) + "ab\nx"],
  ["missing header", "ab\n"],
]) {
  test(`content fails closed on ${name}`, t => {
    mockGit(t, mode => ok(mode === "--batch-check" ? header(entry(), 2) : output));
    assert.throws(() => readGitBlobBatch("owned-fixture", [entry()]), { code: "GIT_READ_FAILED" });
  });
}

for (const result of [{ status: 1, stdout: Buffer.from("private error") }, { error: new Error("private error"), status: null }]) {
  test("Git process errors are sanitized", t => {
    mockGit(t, () => result);
    assert.throws(() => readGitBlobBatch("owned-fixture", [entry()]), error =>
      error.code === "GIT_READ_FAILED" && !error.message.includes("private error"));
  });
}

test("empty input spawns nothing and malformed IDs fail before Git", t => {
  const calls = mockGit(t, () => { throw new Error("must not run"); });
  assert.equal(readGitBlobBatch("owned-fixture", []).size, 0);
  assert.throws(() => readGitBlobBatch("owned-fixture", [{ objectId: "--all", path: "safe" }]), { code: "GIT_READ_FAILED" });
  assert.equal(calls.length, 0);
});
