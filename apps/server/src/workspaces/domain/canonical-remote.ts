import { ChubError } from "@chub/core";

// `owner/repo`, `github.com/owner/repo`, `https://github.com/owner/repo(.git)`, `git@github.com:owner/repo(.git)` or `ssh://git@github.com/…`.
const shapes = [
  /^(?<path>[^/:@\s]+\/[^/:@\s]+)$/,
  /^github\.com\/(?<path>[^/:@\s]+\/[^/:@\s]+)$/i,
  /^https?:\/\/(?:[^@/]+@)?github\.com\/(?<path>[^/\s]+\/[^/\s]+?)\/?$/i,
  /^git@github\.com:(?<path>[^/\s]+\/[^/\s]+)$/i,
  /^ssh:\/\/git@github\.com\/(?<path>[^/\s]+\/[^/\s]+)$/i,
];

/**
 * A Project's remote (GLOSSARY.md): `github.com/<owner>/<repo>`, lower-cased, from a repo's full name or any of its
 * clone URLs, so every way of naming one repo gives one string.
 */
export function canonicalRemote(nameOrUrl: string): string {
  for (const shape of shapes) {
    const path = shape.exec(nameOrUrl.trim())?.groups?.path?.replace(/\.git$/i, "");
    if (path !== undefined && path !== "" && !path.endsWith("/")) return `github.com/${path.toLowerCase()}`;
  }
  throw new ChubError("CHUB_E_VALIDATION", { message: `"${nameOrUrl}" is not a GitHub repo (owner/repo).` });
}
