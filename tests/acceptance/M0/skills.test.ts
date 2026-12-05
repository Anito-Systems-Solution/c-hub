import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { repoRoot } from "./repo-fixture.js";

const vendored = [
  "code-review",
  "codebase-design",
  "diagnosing-bugs",
  "domain-modeling",
  "grill-me",
  "grill-with-docs",
  "grilling",
  "handoff",
  "implement",
  "implement-spec",
  "improve-codebase-architecture",
  "pr",
  "prototype",
  "research",
  "retro",
  "setup-matt-pocock-skills",
  "tdd",
  "to-spec",
  "to-tickets",
  "triage",
  "wayfinder",
  "writing-for-agents",
];
const skillsDir = join(repoRoot, ".agents/skills");
const read = (path: string): string => readFileSync(join(repoRoot, path), "utf8");

describe("M0-01 vendored engineering Skills", () => {
  test("M0-01/AC7 the engineering Skills are vendored once and visible to Claude Code", () => {
    const link = join(repoRoot, ".claude/skills");
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(realpathSync(link)).toBe(realpathSync(skillsDir));
    expect(readdirSync(link).sort()).toEqual(vendored);
    expect(read(".claude/skills/tdd/SKILL.md")).toMatch(/^---\nname: tdd\n/);

    const licence = read(".agents/skills/tdd/LICENSE");
    for (const skill of vendored) {
      const name = /^---\nname: (.+)\n/.exec(read(`.agents/skills/${skill}/SKILL.md`))?.[1];
      expect(name, skill).toBe(skill);
      expect(read(`.agents/skills/${skill}/LICENSE`), skill).toBe(licence);
    }
  });

  test("M0-01/AC-V1 only the engineering Skills chub uses are vendored", () => {
    expect(readdirSync(skillsDir).sort()).toEqual(vendored);

    const licence = read(".agents/skills/tdd/LICENSE");
    expect(licence).toMatch(/^MIT License\n\nCopyright \(c\) 2026 Matt Pocock\n/);
    expect(licence).toContain("Permission is hereby granted, free of charge");

    const lifted = read("LIFTED.md");
    expect(lifted).toContain("https://github.com/mattpocock/skills");
    expect(lifted).toContain("5da0a4333732cf4228a9a8cdb3559d0032ae96ef");
    expect(lifted).toMatch(/chub edits: none/i);
  });

  test("M0-01/AC-V2 the README credits the pack", () => {
    expect(read("README.md")).toContain("includes engineering Skills by Matt Pocock (MIT)");
  });
});
