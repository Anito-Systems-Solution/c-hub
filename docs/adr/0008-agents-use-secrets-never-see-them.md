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
