# Architecture map v1 (archived)

The first architecture map, made by other agents on 2026-12-04. Kept for reference only.

**Why it was archived** (audited 2026-12-05):

- **Its 37 tests are self-referential.** They check the drawing against rules the same agents wrote, never against the upstream code.
- **It has 11 blocking errors.** The biggest: it planned a Python core and treated ai-memory as a small Rust sidecar, when ai-memory is ~720k lines and three-quarters of the combined code.

The full audit is in [`../../design/system-design-v2.html`](../../design/system-design-v2.html), section "The old map gets the components right but the foundation wrong".
