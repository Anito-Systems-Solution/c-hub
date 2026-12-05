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

describe("#194 user-only Skills in the steering files", () => {
  // A Skill with `disable-model-invocation: true` can only be started by a person typing `/<name>`; the Skill tool
  // refuses it. So the files Agents follow must not tell a session to run one as a slash command. The check matches the
  // imperative phrasings (run, use, invoke, finish with …); a plain pointer such as "through `/to-tickets`" is allowed.
  const steering = [
    "AGENTS.md",
    "CODING_STANDARDS.md",
    ...readdirSync(join(repoRoot, "docs/agents")).map((file) => `docs/agents/${file}`),
    ...readdirSync(join(repoRoot, ".claude/agents")).map((file) => `.claude/agents/${file}`),
  ];
  const userOnly = vendored.filter((skill) =>
    /^disable-model-invocation: true$/m.test(read(`.agents/skills/${skill}/SKILL.md`)),
  );

  test("#194/AC1 no steering file tells a session to run a user-only Skill as a slash command", () => {
    expect(userOnly).toContain("retro");
    const offences = steering.flatMap((path) =>
      userOnly.flatMap((skill) => {
        const slashCommandPattern = `\`/${skill}(?:\\s[^\`]*)?\``;
        const invokesPattern = new RegExp(
          `\\b(?:run|runs|running|use|uses|invoke|call|finish with|ends with)\\s+${slashCommandPattern}|${slashCommandPattern}\\s+(?:has been|is) run`,
          "i",
        );
        return read(path)
          .split("\n")
          .flatMap((line, index) => (invokesPattern.test(line) ? [`${path}:${String(index + 1)} /${skill}`] : []));
      }),
    );
    expect(offences).toEqual([]);
  });

  test("#194/AC2 the Ticket retro is read from its SKILL.md, and with no person present its findings go to the Ticket", () => {
    const retroStep =
      /^7\. \*\*Retro:\*\*[\s\S]*?(?=^8\. )/m.exec(read("docs/agents/working-on-tickets.md"))?.[0] ?? "";
    expect(retroStep).toContain("`.agents/skills/retro/SKILL.md`");
    expect(retroStep).toContain("Post the findings as a comment on the Ticket.");
    expect(retroStep).toMatch(/no person is present[^.]*\bcomment\b[^.]*"present these candidates to the user"/i);
  });
});
