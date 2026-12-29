import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [{ ignores: [".next/**", "src/generated/**", "next-env.d.ts"] }, ...next, ...ts,
  // Media is private and served by this app, so Next's image optimizer does not apply.
  { rules: { "@next/next/no-img-element": "off" } },
];
export default config;
