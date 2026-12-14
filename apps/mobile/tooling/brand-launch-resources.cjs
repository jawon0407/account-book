const fs = require("node:fs");
const path = require("node:path");

// Same generated resources for Expo's actual launcher and the isolated QA flavor.
// The PNG is the exported Figma layer, including its original transparent margins.
const ns = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const blue = "#0066FF";
const brand =
  '<item android:width="282dp" android:height="94dp" android:gravity="center" android:drawable="@drawable/account_book_brand_logo"/>';
const fill = (color) =>
  '<item><shape android:shape="rectangle"><solid android:color="' +
  color +
  '"/></shape></item>';
function theme(modern) {
  const item = (key, value) =>
    '<item name="android:' + key + '">' + value + "</item>";
  return (
    '<resources><style name="AccountBookBrandLaunch" parent="@style/AppTheme">' +
    item("windowBackground", "@drawable/account_book_launch_background") +
    item("statusBarColor", blue) +
    item("navigationBarColor", blue) +
    item("windowLightStatusBar", "false") +
    (modern
      ? item("windowSplashScreenBackground", blue) +
        item(
          "windowSplashScreenAnimatedIcon",
          "@drawable/account_book_launch_icon",
        )
      : "") +
    "</style></resources>\n"
  );
}
function writeBrandLaunchResources(resDir, logoPath) {
  const png = fs.readFileSync(logoPath);
  if (
    png.length < 24 ||
    !png.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
  )
    throw Error("Brand launch requires the exported PNG.");
  function write(rel, value) {
    const target = path.join(resDir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, value);
  }
  write("drawable-nodpi/account_book_brand_logo.png", png);
  write(
    "drawable/account_book_launch_background.xml",
    "<layer-list " + ns + ">" + fill(blue) + brand + "</layer-list>\n",
  );
  // Android 12+ masks splash icons. Use the system 288dp canvas with the visible
  // brand artwork centered within the safe circle, never stretch the wordmark.
  const canvas =
    '<item><shape android:shape="rectangle"><size android:width="288dp" android:height="288dp"/><solid android:color="@android:color/transparent"/></shape></item>';
  // Fractions follow the actual icon viewport, even when the launcher renders smaller than 288dp.
  // 78% × 26% maintains the exported 3:1 aspect ratio and adds mask clearance.
  const scalableBrand = '<item><inset android:insetLeft="11%" android:insetRight="11%" android:insetTop="37%" android:insetBottom="37%"><bitmap android:src="@drawable/account_book_brand_logo" android:gravity="fill" android:filter="true"/></inset></item>';
  write(
    "drawable/account_book_launch_icon.xml",
    "<layer-list " + ns + ">" + canvas + scalableBrand + "</layer-list>\n",
  );
  write("values/account_book_brand_launch.xml", theme(false));
  write("values-v31/account_book_brand_launch.xml", theme(true));
}
module.exports = { writeBrandLaunchResources };
if (require.main === module) {
  if (process.argv.length !== 4)
    throw Error("Expected Android res directory and branded PNG.");
  writeBrandLaunchResources(process.argv[2], process.argv[3]);
}
