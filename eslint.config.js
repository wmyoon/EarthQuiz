// ESLint (development only): recommended JS + typescript-eslint rules, plus the two classic React hooks
// rules (rules-of-hooks, exhaustive-deps) to catch stale closures. Run with `npm run lint`.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "dist-stage/**",
      "public/**",
      "docs/**",
      "node_modules/**",
      "scripts/data/**",
      "playwright-report/**",
      "test-results/**",
      // Daily answer keys, generated at deploy time (scripts/build-answer-keys.ts).
      "server/generated/**",
      // iCloud duplicates such as "App 2.tsx" or "registry 3.ts".
      "**/* [2-9].*",
    ],
  },
  {
    files: ["src/**/*.{ts,tsx}", "scripts/**/*.ts", "e2e/**/*.ts", "server/**/*.ts", "functions/**/*.ts", "reports/**/*.ts"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      // Only the classic hooks rules; the plugin's React Compiler rules are not enabled.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      // A leading underscore marks a deliberately unused parameter or destructured-away field.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" },
      ],
    },
    // Comments that disable a rule which no longer fires are reported, so they get removed.
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
);
