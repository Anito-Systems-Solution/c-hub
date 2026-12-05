# chub has its own Vault, and Agents use Secrets without seeing them

chub stores a team's Secrets in its own Postgres, with envelope encryption: one data key per Workspace, wrapped by a master key the server receives at start. Agents get only Secret names and References. Values are injected into one process with `chub run`, masked in that process's output, masked again by the capture client, and every use is recorded on the Session. Using a Project Secret needs write access to the repo, and `prod` is humans-only by default. We built the Vault in instead of integrating one because chub already has the identity (GitHub), the scoping (Workspace/Project) and the audit trail (Sessions). Value-free agent access is the rule because prompt-injected agents have already leaked `.env` files (CVE-2025-55284, Nx "s1ngularity"). See `docs/research/secrets-vault.md`.

## Considered Options

- **OpenBao (MPL-2.0):** good licence, but no GitHub sign-in or TypeScript SDK, and a second service to run. It's a candidate for a v2 adapter.
- **Infisical:** MIT core, but audit logs, role-based access and OIDC sign-in are paid features.
- **HashiCorp Vault, Bitwarden, Passbolt:** rejected because of their licences (BSL, AGPL or proprietary).
- **An MCP tool that returns values:** rejected, because the value would enter the model's context and the recorded transcripts.

## Consequences

- chub's server becomes a high-value target. Losing the master key means losing every Secret, so it's backed up separately from the database.
- Until the v2 credential proxy exists, a value still exists in the process that uses it on the developer's machine.

## Amended 2026-12-05 (#153)

The audit (#153, item 5) found that the design above protects against **accidental** leaks, but not against an Agent that has been told to get a value. An Agent runs as its person, on their machine, so it could read the CLI token from the keychain and call `POST /v1/secrets/resolve` itself. An admin's token could switch off `humans_only`, and a writer could set `prod` Secrets. The M6 Tickets (#81, #85, #86, #88) add this hardening:

- **A browser session plus a step-up** for anything that weakens protection: turning `humans_only` on or off, and setting or deleting Secrets in a humans-only environment. The step-up is a chub web page that shows the Project, the environment and the command being approved. GitHub's device flow stays off (M0-00).
- **Revealing a humans-only value needs a fresh sign-in.**
- **CLI tokens expire and can be revoked**, per machine.
- **The server masks known values at ingest**, so a value that reaches a Session upload is masked even if the capture client missed it. The mask-list matching design is reworked in M6, because exact matching on every event can't meet #86's original AC7.
- **`secret_audit` is append-only**, and each row has an id, the Workspace, a timestamp, and the token and machine that acted.
- **Access is re-checked on every resolve**, never served from a cache.
- **The model key is stored in the Vault**, not under its own cipher (M5-03b, ADR 0016, follows M6-01a).
- **Postgres gets its own stable secret**, so rotating the master key doesn't break the database connection (M0-11).

**The remaining risk, stated plainly.** Requirement 10 (`docs/requirements.md`) is met against accidental leaks: values never enter a Prompt, a transcript, a log or chub's own records. It is **not** fully met against a determined, prompt-injected Agent on a developer's machine. That Agent acts as its person: it can run `chub run` with a Secret its person may use and print or send the value from inside that process, and masking only catches values it knows in the forms it knows. The hardening narrows what such an Agent can do (no weakening protection, no humans-only values, no silent use, since every resolve is audited), but it doesn't close the gap. Closing it needs the v2 credential proxy, where the value never reaches the developer's machine. Teams should keep `prod` humans-only and give Agents only the Secrets their work needs.
