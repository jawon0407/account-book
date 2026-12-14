const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { mkdtemp, readFile, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");
const { prepareKoreanFont } = require("../modules/brand-typography/prepare-noto-sans-kr.cjs");

const main = join(__dirname, "../modules/brand-typography/android/src/main");
const gitBlob = (data) => createHash("sha1").update("blob " + data.length + "\0").update(data).digest("hex");

test("ships both pinned auxiliary fonts, their separate licenses and local KR fallback registration", () => {
  const source=readFileSync(join(main,"java/com/accountbook/typography/BrandTypographyPackage.kt"),"utf8");
  for(const [stem,name,family,ttfHash,oflHash] of [
    ["inter","Inter","Inter","047c92f6e2212473dc436020afed689527076d44","21f6aff961064c2e429f570995e446bcdd555422"],
    ["noto_sans","NotoSans","Noto Sans","75575046c015ff623a848096a15779867ba71453","6843f31878c9945e1e71e1baa275546b4eefead8"],
  ]){
    assert.equal(gitBlob(readFileSync(join(main,"res/font/"+stem+"_variable.ttf"))),ttfHash);
    const ofl=readFileSync(join(main,"assets/licenses/"+name+"-OFL.txt"),"utf8");
    assert.equal(gitBlob(Buffer.from(ofl.replace(/\r\n/g,"\n"))),oflHash);
    const legacy=readFileSync(join(main,"res/font/accountbook_"+stem+".xml"),"utf8");
    for(const weight of [300,400,500]){
      assert.ok(legacy.includes(`app:fontWeight="${weight}" app:fontVariationSettings="'wght' ${weight}"`));
    }
    assert.ok(source.includes('"'+family+'"'));
  }
  assert.ok(source.includes("addCustomFallback(korean)"));
});

test("prepares the original licensed Korean font and preserves the Android weights", async () => {
  const ttf = await readFile(await prepareKoreanFont());
  const license = readFileSync(join(main, "assets/licenses/NotoSansKR-OFL.txt"));
  assert.equal(gitBlob(ttf), "b386890ba945e1f39448a6b59f20c5d194f58808");
  // Compare the official licence text independently of a checkout's line-ending conversion.
  assert.equal(gitBlob(Buffer.from(license.toString("utf8").replace(/\r\n/g, "\n"))),
    "1c9f43281b8f216c5461fe9ac729afbade7724e4");
  const fvar = Array.from({length: ttf.readUInt16BE(4)}, (_, i) => 12 + 16 * i)
    .find((p) => ttf.toString("ascii", p, p + 4) === "fvar");
  assert.ok(fvar, "not a variable font");
  const start = ttf.readUInt32BE(fvar + 8);
  const axes = start + ttf.readUInt16BE(start + 4);
  assert.equal(ttf.toString("ascii", axes, axes + 4), "wght");
  // This upstream binary's default is Thin, not Regular; the XML must explicitly
  // bind the Regular entry to 400 instead of relying on the file default.
  assert.deepEqual([4,8,12].map((offset) => ttf.readInt32BE(axes + offset) / 65536), [100,100,900]);
  const family = readFileSync(join(main, "res/font/accountbook_noto_kr.xml"), "utf8");
  const variants = [...family.matchAll(/<font\s([^>]+)\/>/g)].map(([, attrs]) => ({
    file: attrs.match(/app:font="([^"]+)"/)?.[1],
    weight: Number(attrs.match(/app:fontWeight="(\d+)"/)?.[1]),
    axis: Number(attrs.match(/app:fontVariationSettings="'wght' (\d+)"/)?.[1]),
  }));
  assert.deepEqual(variants, [100,200,300,400,500,600,700,800,900].map(weight => ({
    file:"@font/noto_sans_kr_variable", weight, axis:weight,
  })));
});

async function isolatedFontPaths(t) {
  const root = await mkdtemp(join(tmpdir(), "account-book-font-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { output: join(root, "font.ttf"), cache: join(root, "cached.ttf") };
}

test("rehydrates the same verified font offline after generated resources are gone", async (t) => {
  const paths = await isolatedFontPaths(t);
  const original = await readFile(await prepareKoreanFont());
  await writeFile(paths.cache, original);
  const result = await prepareKoreanFont({ ...paths, offline: true });
  assert.equal(gitBlob(await readFile(result)), "b386890ba945e1f39448a6b59f20c5d194f58808");
});

test("rejects a same-size tampered cache instead of generating a resource", async (t) => {
  const paths = await isolatedFontPaths(t);
  const corrupt = await readFile(await prepareKoreanFont());
  corrupt[corrupt.length - 1] ^= 1;
  await writeFile(paths.cache, corrupt);
  await assert.rejects(prepareKoreanFont({ ...paths, offline: true }), /SHA-256/);
  await assert.rejects(readFile(paths.output), { code: "ENOENT" });
});

test("fails offline without a verified candidate and rejects a truncated download", async (t) => {
  const paths = await isolatedFontPaths(t);
  await assert.rejects(prepareKoreanFont({ ...paths, offline: true }), /cache missing/);
  await assert.rejects(prepareKoreanFont({
    ...paths,
    fetchFont: async () => new Response(Uint8Array.of(0, 1, 0, 0)),
  }), /pinned size/);
  await assert.rejects(readFile(paths.output), { code: "ENOENT" });
  await assert.rejects(readFile(paths.cache), { code: "ENOENT" });
});
