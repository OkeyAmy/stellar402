import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

/** Next 16 flat config — `next/core-web-vitals` + `next/typescript`, no overrides. */
const config = [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "next-env.d.ts",
      "stellar/target/**",
      "stellar/contracts/**/target/**",
    ],
  },
  ...coreWebVitals,
  ...typescript,
  {
    // The IPv4 DNS preload is plain CommonJS by design (`node --require`).
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
];

export default config;
