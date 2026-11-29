import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// CLAUDE.md rule 7: domain code never reads the real clock; it receives instants.
const noRealClock = [
  { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: "Use businessNow()/systemNow() from src/lib/clock.ts and pass the instant in." },
  { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: "Use businessNow()/systemNow() from src/lib/clock.ts and pass the instant in." },
];

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { files: ["src/domain/**/*.ts"], rules: { "no-restricted-syntax": ["error", ...noRealClock] } },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "node_modules/**", "analytics/.venv/**"]),
]);
