const { createHash, randomUUID } = require("node:crypto");
const { lstat, mkdir, readFile, rename, unlink, writeFile } = require("node:fs/promises");
const { basename, dirname, isAbsolute, join } = require("node:path");

// The pinned upstream bytes are identical to the font originally embedded in the app.
const source = "https://raw.githubusercontent.com/google/fonts/b38c5c93af322c45f633e17ac440ec1e6c94d489/ofl/notosanskr/NotoSansKR%5Bwght%5D.ttf";
const size = 10_414_588;
const sha256 = "194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252";
const filename = "noto_sans_kr_variable.ttf";
const outputFile = join(__dirname, "android/build/generated/account-book-fonts/res/font", filename);
const cacheFile = join(__dirname, "android/.gradle/account-book-fonts", sha256, filename);

function verifiedBytes(bytes) {
  if (bytes.length !== size || bytes.readUInt32BE(0) !== 0x00010000 ||
      createHash("sha256").update(bytes).digest("hex") !== sha256) {
    throw new Error("Noto Sans KR does not match the pinned size, font format, or SHA-256.");
  }
  return bytes;
}

async function readVerified(path) {
  const info = await lstat(path).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (info === null) return null;
  if (!info.isFile() || info.size !== size) {
    throw new Error("Invalid generated or cached Noto Sans KR file; remove it before retrying.");
  }
  return verifiedBytes(await readFile(path));
}

async function downloadVerified(fetchFont) {
  const response = await fetchFont(source, {
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status !== 200 || !response.body) {
    throw new Error("Could not obtain the official Noto Sans KR font.");
  }
  const bytes = Buffer.alloc(size);
  let offset = 0;
  for await (const chunk of response.body) {
    if (chunk.byteLength > size - offset) throw new Error("Noto Sans KR exceeded the pinned size.");
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return verifiedBytes(bytes.subarray(0, offset));
}

async function writeVerified(path, bytes) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + "." + randomUUID() + ".tmp";
  await writeFile(temporary, bytes, { flag: "wx" });
  try {
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

/** Materializes a verified Android build resource; never downloads at app runtime. */
async function prepareKoreanFont({
  output = outputFile,
  cache = cacheFile,
  offline = false,
  fetchFont = globalThis.fetch,
} = {}) {
  if (await readVerified(output)) return output;
  let bytes = await readVerified(cache);
  if (!bytes) {
    if (offline) throw new Error("Verified Noto Sans KR cache missing in offline mode.");
    bytes = await downloadVerified(fetchFont);
    await writeVerified(cache, bytes);
  }
  await writeVerified(output, bytes);
  return output;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const offline = args[0] === "--offline";
  if (offline) args.shift();
  const output = args[0] ?? outputFile;
  if (args.length > 1 || !isAbsolute(output) || basename(output) !== filename) {
    console.error("Usage: node prepare-noto-sans-kr.cjs [--offline] [absolute destination font file]");
    process.exitCode = 1;
  } else {
    prepareKoreanFont({ offline, output }).catch(error => {
      console.error("Font preparation failed: " + error.message);
      process.exitCode = 1;
    });
  }
}

module.exports = { prepareKoreanFont };
