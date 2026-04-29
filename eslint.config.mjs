import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    // Project-wide rule tuning.
    // `no-explicit-any` is downgraded to a warning because this codebase has
    // ~67 legitimate `any` sites concentrated in Firestore raw-data hooks
    // (use-collection / use-doc / non-blocking-updates), Genkit AI flow plumbing,
    // and unknown-shape error handlers. Typing each properly is a real
    // refactor (introduce generics on the hooks, narrow Genkit return types)
    // and well out of scope for a lint cleanup. Per the audit playbook,
    // anything past the 50-disable threshold should be downgraded rather
    // than blanket-suppressed inline. Keeping it as a warning preserves
    // pressure to fix new instances without blocking the build.
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    // One-off ts-node scripts and config files use CommonJS require for
    // gitignored JSON (service-account.json) and Tailwind plugins. They never
    // ship to the browser bundle, so the no-require-imports rule is noise here.
    files: ["scripts/**/*.ts", "scripts/**/*.tsx", "tailwind.config.ts"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      "functions/lib/**",
      "ios/**",
      ".firebase/**",
      ".genkit/**",
      ".worktrees/**",
      "tests/rules/node_modules/**",
    ],
  },
];

export default eslintConfig;
