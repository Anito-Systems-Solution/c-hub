// The `check:map` rules that need GitHub (#282): milestones, Specs and Tickets agree with the map. Pure functions
// over the `github` facts map-lib.mjs reads: { milestones: [{ title }], specs: [{ number, milestone }],
// tickets: [{ number, milestone, parent }] }, where a milestone is its title and `parent` a Spec number or null.

const mismatch = (rule) => (message) => ({ rule, message });

function milestoneSpecs({ github }) {
  return github.milestones.flatMap(({ title }) => {
    const specs = github.specs.filter((spec) => spec.milestone === title).map((spec) => `#${spec.number}`);
    if (specs.length === 1) return [];
    const found = specs.length === 0 ? "none" : specs.join(", ");
    return [mismatch("milestones")(`milestone "${title}" needs exactly one spec issue, found ${found}`)];
  });
}

function ticketParents({ github }) {
  const out = mismatch("specs");
  return github.tickets.flatMap((ticket) => {
    if (!ticket.milestone) return [out(`Ticket #${ticket.number} has no milestone`)];
    const spec = github.specs.find((s) => s.milestone === ticket.milestone);
    if (!spec || spec.number === ticket.parent) return [];
    const parent = ticket.parent ? `#${ticket.parent}` : "no Spec";
    return [
      out(
        `Ticket #${ticket.number} is in "${ticket.milestone}", whose Spec is #${spec.number}, but its parent is ${parent}`,
      ),
    ];
  });
}

function ticketComponents({ map, github }) {
  const out = mismatch("tickets");
  const mapped = new Set(map.components.flatMap((c) => c.tickets));
  const onGitHub = new Set(github.tickets.map((ticket) => ticket.number));
  const unmapped = github.tickets
    .filter((ticket) => !mapped.has(ticket.number))
    .map((ticket) => out(`Ticket #${ticket.number} is in no component`));
  const notTickets = map.components.flatMap((c) =>
    c.tickets.filter((n) => !onGitHub.has(n)).map((n) => out(`${c.id} lists #${n}, which is not a ticket issue`)),
  );
  return [...unmapped, ...notTickets];
}

const GITHUB_RULES = [milestoneSpecs, ticketParents, ticketComponents];

/** Every mismatch between the map and GitHub's milestones, Specs and Tickets. */
export const githubMismatches = (facts) => GITHUB_RULES.flatMap((rule) => rule(facts));
