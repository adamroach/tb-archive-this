#!/usr/bin/env node
// Builds a throwaway add-on that exposes only the named Experiments (from addon/experiments) with an empty
// background page, for exercising them through .context/marionette/bg-eval.js.
// usage: node test/e2e/make-test-addon.mjs <outdir> messageFilters [extendedCommands ...]
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const [out, ...names] = process.argv.slice(2);
const full = JSON.parse(readFileSync(join(root, "addon", "manifest.json"), "utf8"));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const experiment_apis = {};
for (const n of names) {
  experiment_apis[n] = full.experiment_apis[n];
  cpSync(join(root, "addon", "experiments", n), join(out, "experiments", n), { recursive: true });
}
writeFileSync(join(out, "bg.js"), "// intentionally empty\n");
writeFileSync(
  join(out, "manifest.json"),
  JSON.stringify(
    {
      manifest_version: 3,
      name: "experiment-test",
      version: "1.0",
      browser_specific_settings: { gecko: { id: "experiment-test@example.invalid" } },
      background: { scripts: ["bg.js"] },
      permissions: full.permissions,
      experiment_apis,
    },
    null,
    2
  )
);
console.log(out);
