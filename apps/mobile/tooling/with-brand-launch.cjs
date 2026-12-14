const path = require("node:path");
const {
  withAndroidManifest,
  withDangerousMod,
} = require("expo/config-plugins");
const { writeBrandLaunchResources } = require("./brand-launch-resources.cjs");

module.exports = function withBrandLaunch(config) {
  config = withAndroidManifest(config, (mod) => {
    const main = mod.modResults.manifest.application?.[0]?.activity?.find(
      (a) =>
        a.$["android:name"] === ".MainActivity" ||
        a.$["android:name"] === "com.accountbook.dev.MainActivity",
    );
    if (!main) throw Error("Expected the Account Book Android launcher.");
    main.$["android:theme"] = "@style/AccountBookBrandLaunch";
    return mod;
  });
  return withDangerousMod(config, [
    "android",
    async (mod) => {
      writeBrandLaunchResources(
        path.join(mod.modRequest.platformProjectRoot, "app/src/main/res"),
        path.join(mod.modRequest.projectRoot, "assets/auth/splash-logo.png"),
      );
      return mod;
    },
  ]);
};
