#!/usr/bin/env node
// Creates correctly placed skeletons, so nobody has to guess where a file goes (ADR 0010).
// Usage: node scripts/new.mjs <kind> …   (run with no arguments for the list of kinds)
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readConfig } from "./layout-rules.mjs";

const root = process.cwd();
const kebab = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const verbObject = /^[a-z0-9]+(_[a-z0-9]+)+$/;
// Folder names a feature can't take: banned anywhere, or reserved for shared and lifted code.
const reservedFeatures = ["utils", "lib", "misc", "common", "helpers", "shared", "lifted"];

class UsageError extends Error {}

const exportStub = "export {};\n";

const packageJson = (name) =>
  `${JSON.stringify(
    {
      name,
      version: "0.0.0",
      private: true,
      type: "module",
      exports: { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" } },
    },
    null,
    2,
  )}\n`;

const tsconfig = `${JSON.stringify(
  { extends: "../../tsconfig.base.json", compilerOptions: { rootDir: "src", outDir: "dist" }, include: ["src"] },
  null,
  2,
)}\n`;

function requireName(value, label, pattern = kebab) {
  if (!value) throw new UsageError(`Missing ${label}.`);
  if (!pattern.test(value))
    throw new UsageError(`${label} "${value}" must be ${pattern === kebab ? "kebab-case" : "snake_case verb_object"}.`);
  return value;
}

function requireModule(module) {
  if (!module) throw new UsageError("Missing module, for example apps/server.");
  const { modules } = readConfig(root);
  if (!modules.includes(module)) throw new UsageError(`Unknown module "${module}". Known: ${modules.join(", ")}.`);
  return module;
}

function requireFeatureName(feature) {
  requireName(feature, "feature");
  if (reservedFeatures.includes(feature))
    throw new UsageError(`"${feature}" can't be a feature name; pick a glossary term.`);
  return feature;
}

function requireFeature(module, feature) {
  requireFeatureName(feature);
  if (!existsSync(join(root, module, "src", feature, "index.ts"))) {
    throw new UsageError(
      `No feature "${feature}" in ${module}. Create it first: pnpm new feature ${module} ${feature}`,
    );
  }
  return feature;
}

const transport = (suffix) => (module, feature, name) => {
  requireModule(module);
  requireFeature(module, feature);
  requireName(name, "name");
  return [[`${module}/src/${feature}/transport/${name}.${suffix}.ts`, exportStub]];
};

function nextMigrationNumber() {
  const dir = join(root, "apps/server/migrations");
  const numbers = existsSync(dir) ? readdirSync(dir).map((file) => Number.parseInt(file.slice(0, 4), 10)) : [];
  const next = Math.max(0, ...numbers.filter(Number.isFinite)) + 1;
  if (next > 9999) throw new UsageError("Migration numbers stop at 9999; this needs a layout change.");
  return String(next).padStart(4, "0");
}

/** Appends a line to a JSON array kept one entry per line, without reformatting the rest of the file. */
function appendToArray(file, arrayStart, entry) {
  const text = readFileSync(join(root, file), "utf8");
  const start = text.indexOf(arrayStart);
  const end = text.indexOf("\n  ]", start);
  if (start === -1 || end === -1) throw new Error(`${file}: can't find ${arrayStart}`);
  writeFileSync(join(root, file), `${text.slice(0, end)},\n    ${entry}${text.slice(end)}`);
}

function addModule(path) {
  appendToArray("layout.config.json", '"modules": [', JSON.stringify(path));
  appendToArray("tsconfig.json", '"references": [', `{ "path": ${JSON.stringify(path)} }`);
}

const kinds = {
  module: {
    usage: "module <apps|packages>/<name>",
    plan(path) {
      const match = /^(apps|packages)\/(.+)$/.exec(path ?? "");
      if (!match) throw new UsageError("Module path must be apps/<name> or packages/<name>.");
      requireName(match[2], "module name");
      if (readConfig(root).modules.includes(path)) throw new UsageError(`Module "${path}" already exists.`);
      return [
        [`${path}/package.json`, packageJson(`@chub/${match[2]}`)],
        [`${path}/tsconfig.json`, tsconfig],
        [`${path}/src/index.ts`, exportStub],
      ];
    },
    after(path) {
      addModule(path);
      return ["layout.config.json (module added; a new module also needs an ADR)", "tsconfig.json (reference added)"];
    },
  },
  feature: {
    usage: "feature <module> <feature>",
    plan(module, feature) {
      requireModule(module);
      requireFeatureName(feature);
      return [[`${module}/src/${feature}/index.ts`, exportStub]];
    },
  },
  route: { usage: "route <module> <feature> <name>", plan: transport("route") },
  tool: { usage: "tool <module> <feature> <name>", plan: transport("tool") },
  command: { usage: "command <module> <feature> <name>", plan: transport("command") },
  migration: {
    usage: "migration <verb_object>",
    plan(name) {
      requireName(name, "migration name", verbObject);
      return [[`apps/server/migrations/${nextMigrationNumber()}_${name}.sql`, `-- ${name.replaceAll("_", " ")}\n`]];
    },
  },
};

function main([kind, ...args]) {
  if (!Object.hasOwn(kinds, kind ?? "")) {
    throw new UsageError(
      `Unknown kind "${kind ?? ""}". Kinds: ${Object.values(kinds)
        .map((k) => k.usage)
        .join(" | ")}`,
    );
  }
  const files = kinds[kind].plan(...args);
  const existing = files.find(([path]) => existsSync(join(root, path)));
  if (existing) throw new UsageError(`${existing[0]} already exists.`);
  for (const [path, content] of files) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
    console.log(path);
  }
  for (const line of kinds[kind].after?.(...args) ?? []) console.log(line);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof UsageError)) throw error;
  console.error(`✖ ${error.message}`);
  process.exitCode = 1;
}
