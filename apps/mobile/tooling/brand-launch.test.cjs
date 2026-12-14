const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { XML } = require("expo/config-plugins");
const app = path.resolve(__dirname, "..");

test("the app launch activity uses a branded resource for both Android launch implementations; other activities are unchanged", async () => {
  const config = require("../app.json").expo;
  const installed = config.plugins.find(
    (p) => p === "./tooling/with-brand-launch.cjs",
  );
  assert.ok(
    installed,
    "the production Expo configuration must register the branded launch plugin",
  );
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "account-book-brand-"));
  try {
    const activity = (name, theme) => ({
      $: { "android:name": name, "android:theme": theme },
    });
    const main = activity(".MainActivity", "@style/Theme.App.SplashScreen");
    const unrelated = activity(".OtherActivity", "@style/AppTheme");
    const manifest = {
      manifest: { application: [{ activity: [unrelated, main] }] },
    };
    const pkg = require(path.join(app, installed));
    const out = pkg({ name: "fixture", slug: "fixture" });
    const modRequest = {
      projectRoot: app,
      platformProjectRoot: root,
      platform: "android",
      modName: "manifest",
    };
    await out.mods.android.manifest({
      ...out,
      modRequest,
      modResults: manifest,
    });
    assert.equal(main.$["android:theme"], "@style/AccountBookBrandLaunch");
    assert.equal(unrelated.$["android:theme"], "@style/AppTheme");
    await out.mods.android.dangerous({
      ...out,
      modRequest: { ...modRequest, modName: "dangerous" },
      modResults: {},
    });
    const res = path.join(root, "app/src/main/res");
    async function readStyle(dir) {
      const doc = await XML.parseXMLAsync(
        await fs.readFile(
          path.join(res, dir, "account_book_brand_launch.xml"),
          "utf8",
        ),
      );
      const style = doc.resources.style.find(
        (s) => s.$.name === main.$["android:theme"].slice(7),
      );
      return Object.fromEntries(style.item.map((it) => [it.$.name, it._]));
    }
    assert.equal(
      (await readStyle("values"))["android:windowBackground"],
      "@drawable/account_book_launch_background",
    );
    const modern = await readStyle("values-v31");
    assert.equal(modern["android:windowSplashScreenBackground"], "#0066FF");
    assert.equal(
      modern["android:windowSplashScreenAnimatedIcon"],
      "@drawable/account_book_launch_icon",
    );
    for (const name of ["background", "icon"]) {
      const item = await XML.parseXMLAsync(
        await fs.readFile(
          path.join(res, "drawable", "account_book_launch_" + name + ".xml"),
          "utf8",
        ),
      );
      if (name === "background") {
        assert.ok(item["layer-list"].item.some(layer=>layer.$?.["android:drawable"]==="@drawable/account_book_brand_logo"));
      } else {
        const inset = item["layer-list"].item.flatMap(layer=>layer.inset??[])[0];
        assert.ok(inset, "system icon artwork must scale with the OEM viewport, not fixed dp");
        const fraction = name => parseFloat(inset.$["android:inset"+name])/100;
        const width=1-fraction("Left")-fraction("Right"), height=1-fraction("Top")-fraction("Bottom");
        assert.ok(Math.abs(width/height-3)<0.01);
        assert.ok(width<=0.82 && width>=0.65);
        assert.equal(fraction("Left"), fraction("Right"));
        assert.equal(fraction("Top"), fraction("Bottom"));
        assert.equal(inset.bitmap[0].$["android:src"],"@drawable/account_book_brand_logo");
      }
    }
    assert.deepEqual(
      await fs.readFile(
        path.join(res, "drawable-nodpi/account_book_brand_logo.png"),
      ),
      await fs.readFile(path.join(app, "assets/auth/splash-logo.png")),
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
