// Every rule `pnpm check:map` runs (#282), as pure functions over the facts map-lib.mjs gathers. Each rule returns
// mismatches `{ rule, message }`; an empty list means that part of the map is in sync.
import { schemaErrors } from "./map-schema.mjs";

/** Whether a repo path matches a `paths` glob: `*` stays inside one folder, `**` crosses folders. */
export function matchesGlob(path, glob) {
  const segments = glob.split("/");
  const source = segments
    .map((segment, i) => {
      const isLast = i === segments.length - 1;
      if (segment === "**") return isLast ? ".*" : "(?:[^/]+/)*";
      const pattern = segment.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
      return isLast ? pattern : `${pattern}/`;
    })
    .join("");
  return new RegExp(`^${source}$`).test(path);
}

const mismatch = (rule) => (message) => ({ rule, message });
const duplicates = (values) => [...new Set(values.filter((value, i) => values.indexOf(value) !== i))];

function ids({ map }) {
  return duplicates(map.components.map((c) => c.id)).map((id) => mismatch("ids")(`component id "${id}" is used twice`));
}

function dependsOn({ map }) {
  const known = new Set(map.components.map((c) => c.id));
  return map.components.flatMap((c) =>
    c.depends_on
      .filter((id) => !known.has(id))
      .map((id) => mismatch("depends-on")(`${c.id} depends on "${id}", which is not a component`)),
  );
}

function ticketsOnce({ map }) {
  return duplicates(map.components.flatMap((c) => c.tickets)).map((n) => {
    const owners = map.components.filter((c) => c.tickets.includes(n)).map((c) => c.id);
    return mismatch("tickets")(`Ticket #${n} is in more than one component: ${owners.join(", ")}`);
  });
}

function adrs({ map, adrs: files }) {
  const byId = new Map(files.map((adr) => [adr.id, adr]));
  const out = mismatch("adrs");
  const cited = [...map.components.flatMap((c) => c.adrs.map((id) => ({ by: c.id, id })))];
  const crossCutting = map.cross_cutting_adrs.map((id) => ({ by: "cross_cutting_adrs", id }));
  const problems = [...cited, ...crossCutting].flatMap(({ by, id }) => {
    if (!byId.has(id)) return [out(`${by} cites ADR ${id}, which is not in docs/adr/`)];
    return byId.get(id).isSuperseded ? [out(`${by} cites ADR ${id}, which is superseded`)] : [];
  });
  const citedIds = new Set([...cited, ...crossCutting].map(({ id }) => id));
  const uncited = files
    .filter((adr) => !adr.isSuperseded && !citedIds.has(adr.id))
    .map((adr) => out(`ADR ${adr.id} is cited by no component and is not in cross_cutting_adrs`));
  return [...problems, ...uncited];
}

function requirementCites({ map, requirements }) {
  const byNumber = new Map(requirements.map((r) => [r.number, r]));
  const out = mismatch("requirements");
  return map.components.flatMap((c) =>
    c.requirements.flatMap((n) => {
      if (!byNumber.has(n)) return [out(`${c.id} delivers requirement ${n}, which is not in docs/requirements.md`)];
      return byNumber.get(n).isDropped ? [out(`${c.id} delivers requirement ${n}, which is dropped`)] : [];
    }),
  );
}

function requirementRegister({ map, requirements }) {
  const out = mismatch("requirements");
  return requirements
    .filter((r) => !r.isDropped)
    .flatMap((r) => {
      const fromMap = map.components.filter((c) => c.requirements.includes(r.number)).map((c) => c.id);
      if (fromMap.length === 0) return [out(`requirement ${r.number} is delivered by no component`)];
      const sorted = (list) => [...list].sort().join(", ");
      if (sorted(fromMap) === sorted(r.components)) return [];
      return [
        out(
          `requirement ${r.number}: requirements.md lists [${sorted(r.components)}] but the map has [${sorted(fromMap)}]`,
        ),
      ];
    });
}

function architecture({ map, architecture: rows }) {
  const out = mismatch("architecture");
  const listed = new Map(rows.map((row) => [row.id, row.name]));
  const mapped = new Set(map.components.map((c) => c.id));
  const fromMap = map.components.flatMap((c) => {
    if (!listed.has(c.id)) return [out(`architecture.md does not list component ${c.id}`)];
    const name = listed.get(c.id);
    return name === c.name ? [] : [out(`architecture.md names ${c.id} "${name}", the map "${c.name}"`)];
  });
  const extra = rows
    .filter((row) => !mapped.has(row.id))
    .map((row) => out(`architecture.md lists ${row.id}, which is not a component`));
  return [...fromMap, ...extra];
}

// A name's domain terms are its runs of Capitalised words ("Briefing and Work Item creation" → "Work Item"). A run
// that starts the name counts only with two or more words ("Eval Suite runner"; "Session capture" is plain English),
// and a name that is all Capitalised is one term ("Vault"). Acronyms and the
// product names below are not domain terms. A term may be plural.
const PROPER_NOUNS = new Set(["GitHub", "PostgreSQL"]);
const isCapitalised = (word) => /^[A-Z][a-z]+$/.test(word) && !PROPER_NOUNS.has(word);

export function domainTerms(name) {
  const words = name.split(/\s+/).map((word) => word.replace(/[,.;:]$/, ""));
  if (words.every(isCapitalised)) return [words.join(" ")];
  const runs = [];
  let run = [];
  for (const word of [...words, ""]) {
    if (isCapitalised(word)) {
      run.push(word);
      continue;
    }
    if (run.length > 0) runs.push(run);
    run = [];
  }
  return runs.filter((r) => r.length > 1 || r !== runs[0] || !isCapitalised(words[0] ?? "")).map((r) => r.join(" "));
}

function glossary({ map, glossary: terms }) {
  const known = new Set(terms);
  const isKnown = (term) =>
    known.has(term) || known.has(term.replace(/s$/, "")) || known.has(term.replace(/ies$/, "y"));
  return map.components.flatMap((c) =>
    domainTerms(c.name)
      .filter((term) => !isKnown(term))
      .map((term) => mismatch("glossary")(`${c.id} is named after "${term}", which is not a term in GLOSSARY.md`)),
  );
}

function lifting({ map, liftingSections }) {
  const sections = new Set(liftingSections);
  return map.components.flatMap((c) =>
    c.lifted_from
      .filter((lift) => !sections.has(lift.section))
      .map((lift) =>
        mismatch("lifting")(`${c.id} lifts from "${lift.section}", which is not a heading in lifting-map.md`),
      ),
  );
}

/** The folders whose files must be covered by some component's `paths` (overlapping globs are fine). */
export const CODE_ROOTS = ["apps", "packages", "workers", "hooks"];
const CODE_FILE = new RegExp(`^(${CODE_ROOTS.join("|")})/`);

function paths({ map, addedFiles }) {
  const globs = map.components.flatMap((c) => c.paths);
  return (addedFiles ?? [])
    .filter((file) => CODE_FILE.test(file))
    .filter((file) => !globs.some((glob) => matchesGlob(file, glob)))
    .map((file) => mismatch("paths")(`${file} is added but no component's paths cover it`));
}

const LOCAL_RULES = [
  ids,
  dependsOn,
  ticketsOnce,
  adrs,
  requirementCites,
  requirementRegister,
  architecture,
  glossary,
  lifting,
  paths,
];

/**
 * Every mismatch between the map and the repo's own files (the GitHub rules are in map-checks-github.mjs). A map
 * that breaks its schema stops there, since the other rules read its fields.
 */
export function localMismatches(facts) {
  const invalid = schemaErrors(facts.schema, facts.map).map(mismatch("schema"));
  if (invalid.length > 0) return invalid;
  return LOCAL_RULES.flatMap((rule) => rule(facts));
}
