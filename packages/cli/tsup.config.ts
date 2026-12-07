import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

const { version } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as { version: string };

// One ESM file. Workspace packages (@chub/*) are inlined so the tarball installs on its own; npm dependencies stay.
export default defineConfig({
  entry: { chub: "src/main.ts" },
  format: ["esm"],
  target: "node22",
  platform: "node",
  clean: true,
  noExternal: [/^@chub\//],
  banner: { js: "#!/usr/bin/env node" },
  define: { CHUB_VERSION: JSON.stringify(version) },
});
