// Reuse the workspace's pinned Vite build dependency, not npx or a remote bundle.
const {createRequire} = require("node:module");
const vite = createRequire(require.resolve("vite/package.json", {paths: [require.resolve("vitest/package.json")]}));
vite("esbuild").buildSync({
  entryPoints: [__dirname + "/browser.ts"], outfile: __dirname + "/build/probe-assets/graph.js",
  bundle: true, platform: "browser", format: "iife", minify: true, target: "chrome100",
  define: { "process.env.NODE_ENV": '"production"' },
});
