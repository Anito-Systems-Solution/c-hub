#!/usr/bin/env node
// Creates correctly placed skeletons, so nobody has to guess where a file goes (ADR 0010).
// Usage: node scripts/new.mjs <kind> …   (run with no arguments for the list of kinds)
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readConfig, writeConfig } from "./layout-rules.mjs";

const root = process.cwd();
const kebab = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const verbObject = /^[a-z0-9]+(_[a-z0-9]+)+$/;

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
  if (!pattern.test(value)) throw new UsageError(`${label} "${value}" must be ${pattern === kebab ? "kebab-case" : "snake_case verb_object"}.`);
  return value;
}

function requireModule(module) {
  if (!module) throw new UsageError("Missing module, for example apps/server.");
  const { modules } = readConfig(root);
  if (!modules.includes(module)) throw new UsageError(`Unknown module "${module}". Known: ${modules.join(", ")}.`);
  return module;
}

function requireFeature(module, feature) {
  requireName(feature, "feature");
  if (!existsSync(join(root, module, "src", feature, "index.ts"))) {
    throw new UsageError(`No feature "${feature}" in ${module}. Create it first: pnpm new feature ${module} ${feature}`);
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
  return String(Math.max(0, ...numbers.filter(Number.isFinite)) + 1).padStart(4, "0");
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
      const config = readConfig(root);
      config.modules.push(path);
      writeConfig(root, config);
      return ["layout.config.json (module added; a new module also needs an ADR)"];
    },
  },
  feature: {
    usage: "feature <module> <feature>",
    plan(module, feature) {
      requireModule(module);
      requireName(feature, "feature");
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
  if (!(kind in kinds)) {
    throw new UsageError(`Unknown kind "${kind ?? ""}". Kinds: ${Object.values(kinds).map((k) => k.usage).join(" | ")}`);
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
  process.exit(1);
}
