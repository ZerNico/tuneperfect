import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

// Take Cloudflare's native correctness, TypeScript and promise rules, not React's model of JSX
// or the preset's JS style plugins. Keep our own Unicorn defaults and Solid 2 checks.
const rules = Object.fromEntries(
  Object.entries(cloudflare.rules ?? {}).filter(
    ([name]) => !/^(react|@nkzw|quality|no-only-tests|unicorn)\//.test(name),
  ),
);

export default defineConfig({
  env: cloudflare.env,
  options: { typeAware: true, typeCheck: false }, // tsc runs separately, with the native addon's declarations
  plugins: ["eslint", "typescript", "unicorn", "oxc", "jsx-a11y", "import", "promise", "vitest"],
  jsPlugins: [{ name: "oracle", specifier: "@tanstack/eslint-plugin-oracles" }],
  categories: { correctness: "warn", suspicious: "warn" },
  ignorePatterns: [
    ...cloudflare.ignorePatterns,
    ".claude/**",
    ".playwright-mcp/**",
    "**/*.local/**",
    "**/routeTree.gen.ts",
    "**/native/types.gen.ts",
    "**/.nitro/**",
    "**/.tanstack-start/**",
    "**/.output/**",
    "**/drizzle/meta/**",
    "**/drizzle/**/snapshot.json",
  ],
  rules: {
    ...rules,
    "no-unused-vars": ["warn", { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    "no-shadow": "off",
    "no-unassigned-vars": "off",
    "jsx-a11y/no-static-element-interactions": "off",
    "jsx-a11y/click-events-have-key-events": "off",
    "jsx-a11y/html-has-lang": "off",
    "jsx-a11y/lang": "off",
    "jsx-a11y/media-has-caption": "off",
    "unicorn/consistent-function-scoping": "off",
    "unicorn/no-empty-file": "off",
    "unicorn/prefer-add-event-listener": "off",

    // Keep Oxfmt's import style, guard clauses and the project's existing array syntax.
    curly: "off",
    eqeqeq: ["error", "always", { null: "ignore" }],
    "@typescript-eslint/array-type": "off",
    "import/consistent-type-specifier-style": "off",
    "import/no-namespace": "off",
    "no-console": "off",
    "object-shorthand": "off",
    "prefer-arrow-callback": "off",
    "prefer-const": ["error", { ignoreReadBeforeAssign: true }],
    "no-promise-executor-return": "off",
    "array-callback-return": ["error", { allowImplicit: true }],

    // Keep the previous correctness and suspicious checks. The new plugins otherwise impose
    // conventions on Vite imports, test mocks and callbacks that aren't part of the preset.
    "import/default": "off",
    "import/no-unassigned-import": "off",
    "import/no-named-as-default": "off",
    "import/no-named-as-default-member": "off",
    "vitest/require-mock-type-parameters": "off",
    "vitest/require-to-throw-message": "off",
    "promise/always-return": "off",
    "promise/no-callback-in-promise": "off",
    "typescript/consistent-return": "off",
    "typescript/no-meaningless-void-operator": "off", // explicit tracked reads in Solid
    "typescript/no-unnecessary-type-conversion": "off",
    "typescript/no-unnecessary-type-arguments": "off",
    "typescript/no-unnecessary-boolean-literal-compare": "off",

    // The native and RPC boundaries still need a separate unsafe-assertion pass.
    "typescript/no-non-null-assertion": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "typescript/no-unsafe-member-access": "off",
    "typescript/no-unsafe-assignment": "off",
    "typescript/no-unsafe-call": "off",
    "typescript/no-unsafe-argument": "off",
    "typescript/no-unsafe-return": "off",
    "typescript/no-unnecessary-type-assertion": "off",
  },
  overrides: [
    ...(cloudflare.overrides ?? []),
    // TanStack's oracle rules, except no-oracle-disable (needs ESLint's getInlineConfigNodes API).
    {
      files: ["packages/oracles/*.oracle.test.ts"],
      rules: {
        "oracle/no-disabled": "error",
        "oracle/no-unit-test": "error",
        "oracle/oracle-property-only": "error",
        "oracle/pure-model": "error",
        "oracle/replayable-seed": "error",
      },
    },
    {
      files: [
        "apps/game/src/lib/queue/{session,lineup}.ts",
        "apps/game/src/lib/webrtc/queue.ts",
        "apps/game/src/lib/ultrastar/rescan-scheduler.ts",
        "apps/game/src/lib/game/{scoring,round-session,player-session,live-pitch,scrolling/song-clock}.ts",
        "apps/app/src/lib/webrtc/connection-controller.ts",
      ],
      rules: { "oracle/probe-form": "error" },
    },
    {
      // The form adapter erases the unused validator slots of TanStack's generic form API.
      files: ["apps/app/src/lib/form.tsx"],
      rules: { "typescript/no-explicit-any": "off" },
    },
    {
      files: ["**/*.cjs"],
      rules: { "typescript/no-require-imports": "off", "typescript/use-unknown-in-catch-callback-variable": "off" },
    },
    {
      files: ["apps/{app,game,web}/src/**/*.{ts,tsx}"],
      jsPlugins: ["eslint-plugin-solid"],
      rules: {
        // Solid's event attributes and controller action maps accept async handlers.
        "@typescript-eslint/no-misused-promises": [
          "error",
          { checksVoidReturn: { attributes: false, properties: false } },
        ],
        "solid/components-return-once": "warn",
        "solid/event-handlers": "warn",
        "solid/imports": "warn",
        "solid/jsx-no-duplicate-props": "warn",
        "solid/jsx-no-script-url": "warn",
        "solid/jsx-no-undef": "warn",
        "solid/no-destructure": "warn",
        "solid/no-innerhtml": "warn",
        "solid/no-react-deps": "warn",
        "solid/no-react-specific-props": "warn",
        "solid/no-unknown-namespaces": "warn",
        "solid/prefer-for": "warn",
        // solid/reactivity still expects Solid 1's one-argument effects.
        "solid/self-closing-comp": "warn",
        "solid/style-prop": "warn",
      },
    },
    {
      files: ["apps/{app,game,web}/src/routes/**/*.tsx"],
      // TanStack Router uses thrown redirect objects for navigation.
      rules: { "typescript/only-throw-error": "off" },
    },
    {
      files: ["apps/api/**/*.test.ts", "packages/**/*.test.ts"],
      // Bun's .rejects matchers are typed as void but must be awaited.
      rules: { "@typescript-eslint/await-thenable": "off" },
    },
  ],
});
