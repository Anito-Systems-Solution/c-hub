// Layer and boundary rules (CODING_STANDARDS.md: Separation of Concerns, Law of Demeter, DIP; ADR 0001).
// Inside a module, a path reads <apps|packages>/<module>/src/<feature>/<layer>/<file>.
const src = "^(.*(?:apps|packages)/[^/]+/src)";
const infrastructure =
  "(?:^|/node_modules/)(?:pg|kysely|fastify|@octokit/[^/]+)(?:/|$)|^(?:node:)?(?:fs|child_process|net)(?:/|$)";

module.exports = {
  forbidden: [
    {
      name: "domain-no-infrastructure",
      comment: "domain/ depends on interfaces it owns; databases, GitHub, the filesystem and the network are injected.",
      severity: "error",
      from: { path: "/domain/" },
      to: { path: infrastructure },
    },
    {
      name: "domain-no-outer-layers",
      comment: "transport → domain ← infra: domain/ never imports its own feature's transport/ or infra/.",
      severity: "error",
      from: { path: `${src}/([^/]+)/domain/` },
      to: { path: "^$1/$2/(?:transport|infra)/" },
    },
    {
      name: "domain-only-core-package",
      comment: "Of chub's own packages, domain/ may import only @chub/core.",
      severity: "error",
      from: { path: "/domain/" },
      to: { path: "(?:^|/node_modules/)@chub/(?!core(?:/|$))" },
    },
    {
      name: "no-feature-internals",
      comment: "Another feature is reached only through its index.ts.",
      severity: "error",
      from: { path: `${src}/([^/]+)/` },
      to: { path: "^$1/[^/]+/[^/]+/", pathNot: ["^$1/$2/", "^$1/(?:shared|lifted)/"] },
    },
    {
      name: "no-deep-package-imports",
      comment: "Another package is imported by its package name only, never a file inside it.",
      severity: "error",
      from: {},
      to: { path: "(?:^|/node_modules/)@chub/[^/]+/.+", pathNot: "/node_modules/@chub/[^/]+/dist/index\\.js$" },
    },
    {
      name: "no-cross-module-files",
      comment: "Another module is imported by its package name only, never by a relative path.",
      severity: "error",
      from: { path: "^(.*(?:apps|packages)/[^/]+)/" },
      to: { path: "(?:apps|packages)/[^/]+/", pathNot: "^$1/" },
    },
    {
      name: "lifted-only-via-index",
      comment: "Code outside src/lifted/<upstream>/ reaches it only through its index.ts (ADR 0001).",
      severity: "error",
      from: { pathNot: "/src/lifted/" },
      to: { path: "/src/lifted/[^/]+/", pathNot: "/src/lifted/[^/]+/index\\.ts$" },
    },
    {
      name: "lifted-upstreams-apart",
      comment: "One lifted upstream reaches another only through its index.ts.",
      severity: "error",
      from: { path: "(/src/lifted/[^/]+/)" },
      to: { path: "/src/lifted/[^/]+/", pathNot: ["$1", "/src/lifted/[^/]+/index\\.ts$"] },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: ["(?:^|/)node_modules/", "(?:^|/)dist/", "^reference/", "^tests/fixtures/"] },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
  },
};
