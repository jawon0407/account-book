const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");

// Verify the linked manifest/resource table, not the prebuild XML or a JS splash screenshot.
const [aapt2, apk] = process.argv.slice(2);
const dump = (...args) => execFileSync(aapt2, ["dump", ...args], {
  encoding: "utf8", windowsHide: true, maxBuffer: 32 * 1024 * 1024,
});
const badge = dump("badging", apk);
assert.match(badge, /package: name='com\.accountbook\.dev\.reminderscenario'/);
assert.match(badge, /launchable-activity: name='com\.accountbook\.probe\.BillActivity'/);
const xml = dump("xmltree", apk, "--file", "AndroidManifest.xml");
assert.doesNotMatch(xml, /android:scheme\([^\n]*="(?:exp\+)?account-book-dev"/);
const resources = dump("resources", apk);
const entries = resources.split(/^\s*resource /m);
const typeAndName = name => entries.find(r => r.trimStart().split(/\s+/, 2)[1] === name);
const style = typeAndName("style/AccountBookBrandLaunch");
assert.ok(style, "Missing compiled branded launch theme");
const id = style.trimStart().split(/\s/)[0];
const activity = xml.split(/^\s*E: activity(?:-alias)?\s+\(line=/m).slice(1)
  .find(a => /android:name\([^\n]*="com\.accountbook\.probe\.BillActivity"/.test(a));
assert.ok(activity?.includes(`android:theme(0x01010000)=@${id}`), "Launcher does not use the brand theme");
const defaultStyle = style.match(/^\s*\(\) \(style\)[^\n]*\n((?:\s*0x[\da-f]+=[^\n]*\n?)+)/m)?.[1];
const android12Style = style.match(/^\s*\(v31\) \(style\)[^\n]*\n((?:\s*0x[\da-f]+=[^\n]*\n?)+)/m)?.[1];
assert.match(defaultStyle ?? "", /0x01010054=@drawable\/account_book_launch_background\b/, "Missing pre-31 window background drawable");
assert.match(android12Style ?? "", /0x0101062c=#(?:ff)?0066ff\b/i, "Missing Android 12 brand background");
assert.match(android12Style ?? "", /0x0101062d=@drawable\/account_book_launch_icon\b/, "Missing Android 12 brand icon");
const logo = typeAndName("drawable/account_book_brand_logo");
assert.match(logo ?? "", /\(file\) res\/[^\s]+\.png type=PNG/, "Native logo PNG missing from APK");
for (const name of ["account_book_launch_background", "account_book_launch_icon"]) {
  const asset = typeAndName(`drawable/${name}`)?.match(/\(file\) (res\/[^\s]+\.xml) type=XML/);
  assert.ok(asset, `Missing compiled ${name}`);
  assert.ok(dump("xmltree", apk, "--file", asset[1]).includes(`${name === "account_book_launch_icon" ? "android:src(0x01010119)" : "android:drawable(0x01010199)"}=@${logo.trimStart().split(/\s/)[0]}`),
    `${name} does not display the packaged brand logo`);
}
console.log("Verified synthetic launcher, legacy and Android 12 brand resources, no dev authentication scheme.");
