// PR titles must be Conventional Commits (ADR 0005); `pnpm check:pr-title` lints them with this config.
export default { extends: ["@commitlint/config-conventional"] };
