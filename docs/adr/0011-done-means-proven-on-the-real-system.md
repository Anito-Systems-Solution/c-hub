# "Done" means proven on the real running system, with logs that explain failures

Agents routinely report work as done that fails as soon as a person runs it, and leave no logs that explain why. chub therefore treats an Agent's claim as worthless without evidence:
- Every acceptance criterion is a scenario with an ID and one automated test. It runs against the production Docker image, a real Postgres and the CLI installed from its packed tarball.
- Mocks of chub's own code are banned in tests.
- The only stand-ins are replays of exchanges recorded from real GitHub and real Agents, and they are checked live against the real services at every milestone gate.
- Every component writes structured logs with one correlation id per action, and every error has a stable code.
- A Ticket closes only with a green CI run linked.
- A milestone is released only after an automated gate deploys it to staging and its smoke scenarios pass against the live deployment.

No step needs a person, because the owner isn't always available (see ADR 0013).

## Considered Options

- **Unit tests with mocks as the main proof:** rejected. They prove the code agrees with the mocks, not that the product works.
- **Live GitHub and live Agents on every PR:** rejected for PR CI because of rate limits, cost and flakiness. Kept for milestone gates and nightly runs, so replays can't drift from reality.

## Consequences

- CI is slower. Building the image and running the acceptance suite takes minutes, not seconds.
- We need a GitHub sandbox repo and test App, plus an API-key budget for the live Agent runs.
