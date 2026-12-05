// Bans GLOSSARY.md's _Avoid_ words in identifiers declared inside `domain/` folders (ADR 0009).
import { readFileSync } from "node:fs";

const glossaryPath = new URL("../GLOSSARY.md", import.meta.url);
// A word right after one of these is GitHub's own vocabulary, not chub's (`githubRepoId`).
const exemptPrefixes = new Set(["github", "git"]);

/** Splits an identifier or phrase into lower-case words: camelCase, PascalCase, snake_case, spaces and hyphens. */
function splitWords(text) {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

/** Reads every _Avoid_ phrase and the term it points to, minus phrases that are themselves glossary terms. */
function readBannedPhrases(markdown) {
  const terms = new Set();
  const banned = [];
  let term = "";
  for (const line of markdown.split("\n")) {
    const heading = /^\*\*(.+?)\*\*:/.exec(line);
    if (heading?.[1]) {
      term = heading[1];
      terms.add(splitWords(term).join(" "));
    }
    if (!line.startsWith("_Avoid_:")) continue;
    const list = line.slice("_Avoid_:".length).replace(/\([^)]*\)/g, "");
    for (const phrase of list.split(",")) {
      const words = splitWords(phrase);
      if (words.length > 0) banned.push({ words, term });
    }
  }
  return banned.filter(({ words }) => !terms.has(words.join(" ")));
}

function findBanned(name, banned) {
  const words = splitWords(name);
  const hits = [];
  for (const { words: phrase, term } of banned) {
    for (let start = 0; start + phrase.length <= words.length; start += 1) {
      const matches = phrase.every((word, offset) => words[start + offset] === word);
      if (matches && !exemptPrefixes.has(words[start - 1] ?? "")) hits.push(`${phrase.join(" ")} → ${term}`);
    }
  }
  return [...new Set(hits)];
}

// Identifier positions that declare a name, as opposed to using one.
const declarations = [
  "VariableDeclarator > Identifier.id",
  "VariableDeclarator > ObjectPattern Identifier",
  "VariableDeclarator > ArrayPattern Identifier",
  ":function > Identifier.id",
  ":function > Identifier.params",
  ":function > AssignmentPattern > Identifier.left",
  "ClassDeclaration > Identifier.id",
  "MethodDefinition > Identifier.key",
  "PropertyDefinition > Identifier.key",
  "TSInterfaceDeclaration > Identifier.id",
  "TSTypeAliasDeclaration > Identifier.id",
  "TSEnumDeclaration > Identifier.id",
  "TSEnumMember > Identifier.id",
  "TSPropertySignature > Identifier.key",
  "TSMethodSignature > Identifier.key",
  "TSParameterProperty Identifier",
].join(", ");

/** @type {import("eslint").Rule.RuleModule} */
export default {
  meta: {
    type: "suggestion",
    docs: { description: "Ban GLOSSARY.md's _Avoid_ words in identifiers declared inside domain/ folders" },
    schema: [{ type: "object", properties: { exceptions: { type: "object" } }, additionalProperties: false }],
    messages: { avoidWord: "'{{name}}' uses a word GLOSSARY.md says to avoid: {{hits}}." },
  },
  create(context) {
    if (!/(^|[\\/])domain[\\/]/.test(context.filename)) return {};
    const exceptions = context.options[0]?.exceptions ?? {};
    const banned = readBannedPhrases(readFileSync(glossaryPath, "utf8"));
    return {
      [declarations](node) {
        if (Object.hasOwn(exceptions, node.name)) return;
        const hits = findBanned(node.name, banned);
        if (hits.length > 0)
          context.report({ node, messageId: "avoidWord", data: { name: node.name, hits: hits.join(", ") } });
      },
    };
  },
};
