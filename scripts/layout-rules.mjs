// The layout gate's rules, shared by layout.mjs (check, print) and new.mjs (ADR 0010).
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const configFile = "layout.config.json";

export function readConfig(root) {
  return JSON.parse(readFileSync(join(root, configFile), "utf8"));
}

export function writeConfig(root, config) {
  writeFileSync(join(root, configFile), `${JSON.stringify(config, null, 2)}\n`);
}

const escapeRegex = (text) => text.replace(/[.+?^$()|[\]\\]/g, "\\$&");

/** Turns a layout pattern into an anchored regex: * is one segment, /** any depth, {a,b} alternatives, <name> a var. */
function patternToRegex(pattern, vars) {
  let out = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (pattern.startsWith("/**", i)) {
      out += "/.+";
      i += 2;
    } else if (char === "*") out += "[^/]+";
    else if (char === "{") out += "(?:";
    else if (char === "}") out += ")";
    else if (char === ",") out += "|";
    else if (char === "<") {
      const end = pattern.indexOf(">", i);
      const name = pattern.slice(i + 1, end);
      if (!(name in vars)) throw new Error(`layout.config.json: unknown var <${name}> in ${pattern}`);
      out += `(?:${vars[name]})`;
      i = end;
    } else out += escapeRegex(char);
  }
  return new RegExp(`^${out}$`);
}

export function compile(config) {
  const vars = { ...config.vars, module: config.modules.map(escapeRegex).join("|") };
  return {
    patterns: config.patterns.map((entry) => ({ ...entry, regex: patternToRegex(entry.pattern, vars) })),
    naming: config.naming.map((rule) => ({
      ...rule,
      scope: new RegExp(rule.scope),
      except: rule.except ? new RegExp(rule.except) : null,
      case: rule.case ? new RegExp(rule.case) : null,
    })),
  };
}

/** Tracked files plus untracked ones git doesn't ignore, minus deleted ones. */
export function listFiles(root) {
  const output = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  });
  const exists = (path) => {
    try {
      lstatSync(join(root, path));
      return true;
    } catch (error) {
      if (error.code === "ENOENT") return false;
      throw error;
    }
  };
  return [...new Set(output.split("\0").filter(Boolean))].filter(exists).sort();
}

function namingViolation(rule, path) {
  const scoped = rule.scope.exec(path);
  if (!scoped || rule.except?.test(path)) return false;
  const segments = path.slice(scoped[0].length).split("/");
  if (rule.forbidden) return path.split("/").some((segment) => rule.forbidden.includes(segment));
  if (rule.case) {
    return segments.some((segment) => segment.split(".").some((part) => !rule.case.test(part)));
  }
  return !rule.suffixes.some((suffix) => path.endsWith(suffix));
}

/** Returns the first reason the path breaks the layout, or null when it's allowed. */
export function checkPath(compiled, path) {
  if (!compiled.patterns.some((entry) => entry.regex.test(path))) return "no-matching-pattern";
  return compiled.naming.find((rule) => namingViolation(rule, path))?.reason ?? null;
}

/** The patterns whose literal start shares the longest prefix with the path. */
export function nearestPatterns(compiled, path, count = 3) {
  const module = path.split("/").slice(0, 2).join("/");
  const shared = (pattern) => {
    const literal = pattern.replace("<module>", module);
    let length = 0;
    while (length < literal.length && literal[length] === path[length]) length += 1;
    return length;
  };
  return compiled.patterns
    .map((entry) => ({ pattern: entry.pattern, score: shared(entry.pattern) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map((entry) => entry.pattern);
}
