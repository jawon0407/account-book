import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default [
  // Generated build/evidence output is not authored application source.
  { ignores: ["node_modules/", "pnpm-lock.yaml", "**/dist/**", "**/.next/**", "output/**", ".gstack/**", "apps/mobile/android/**", "apps/mobile/.expo/**", ".agents/**", ".codex/**", ".superpowers/**", ".worktrees/**"] },
  js.configs.recommended,
  { languageOptions: { globals: globals.node } },
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: ["**/*.{ts,tsx}"] })),
];
