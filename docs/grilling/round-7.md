# Grilling, round 7 (2026-12-05): settled

Input: `../research/secrets-vault.md`

Facts that shape this round:
- **Licences.** OpenBao (MPL-2.0) is the cleanest self-hosted vault, but it has no GitHub sign-in and no TypeScript SDK. Infisical is MIT apart from its `ee/` folders, and audit logs, role-based access and OIDC sign-in are all paid. HashiCorp Vault is BSL. Bitwarden and Passbolt are AGPL or proprietary. 1Password and Doppler can't be fully self-hosted.
- **What works for agents** is letting them *use* a secret without the value ever entering the model's context: `op run` and `infisical run` (inject into one process, mask in output), Claude Code's sandbox `mask` mode, and Infisical Agent Vault's proxy, which swaps in the real credential on the way out.
- **Real leaks:** CVE-2025-55284 (prompt injection made Claude Code read `.env` and leak it over DNS) and the Nx "s1ngularity" attack (local AI CLIs dumped 2,349 secrets). Claude Code's `Read` deny rules don't stop `cat`; only the OS sandbox does.
- **ai-memory** has redaction only (`sanitize.rs`), which matches patterns. It stores no secrets.

## Decision tree

```
P. Secrets
   ├ Q55 names
   ├ Q56 build or integrate
   ├ Q57 the rule: Agents use secrets, never see them
   ├ Q58 how an Agent uses one
   ├ Q59 who can use what
   ├ Q60 protecting the machine
   ├ Q61 audit
   ├ Q62 the master key
   ├ Q63 getting secrets in (.env import, Health)
   └ Q64 what waits for v2
```

## Questions

| # | Question | Recommendation | Answer |
|---|---|---|---|
| Q55 | Names | **Secret**: one private value (password, token, key), stored encrypted in chub. **Secret Reference**: the name an Agent or config uses instead of the value, written `chub://<project>/<env>/<NAME>`. **Vault**: chub's store of Secrets. Avoid "credential", "env var" and "key" as product names. | **Yes** |
| Q56 | Build or integrate | **Build a small Vault inside chub**: the same Postgres, envelope encryption (AES-256-GCM, one data key per Workspace, wrapped by a server master key). chub already has the identity (GitHub sign-in), the scoping (Workspace/Project) and the audit trail (Sessions), and an outside vault would add a second login, a second service and either paid features (Infisical) or no GitHub sign-in (OpenBao). Keep an adapter interface so a team can point chub at OpenBao, Infisical or 1Password later (v2). Lift patterns, not code: `op run` masking and Infisical Agent Vault's placeholder idea. | **Yes** |
| Q57 | The rule | **Agents use Secrets but never see their values.** No MCP tool returns a value. Agents get names and descriptions only, and pass Secret References. Values exist only inside the process that needs them, and are masked in anything that process prints. Humans can see values in the web UI. | **Yes** |
| Q58 | How an Agent uses one | `chub run -- <command>`: chub resolves the Secret References the Project declares (in `chub.secrets.json`, which holds names only and is committed), injects the values as env vars into **that one process**, and replaces any value that appears in its output with `[chub:NAME]`. Project Scripts (Q38) are run through `chub run` too, so the Laravel e2e script gets its DB password without an Agent ever holding it. MCP tool `secrets` lists the names an Agent may use and how to run with them. | **Yes** |
| Q59 | Who can use what | Secrets are scoped as Workspace, Project + environment (`dev`, `staging`, `prod`…), or **personal** (owner only). Using a Project Secret needs **write** access to the repo, not just read: a stricter rule than Q25. Each environment can be marked **humans only**, and `prod` is humans-only by default. An Agent acts as its person, so it can use what that person can, minus humans-only environments. | **Yes** |
| Q60 | Protecting the machine | `chub install` also: adds deny rules for `.env*` and key files in Claude Code, Codex and OpenCode; turns on Claude Code's sandbox where available; sets `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`; adds a PostToolUse hook that masks the exact values chub handed out this Session. The capture client masks those exact values too, before anything is uploaded, on top of ai-memory's pattern redaction. | **Yes** |
| Q61 | Audit | Every use is an event on the Session: who, which Agent, which Secret name, which command (redacted), and when. It shows in the Session timeline and in the Secret's own history. Values are never logged. | **Yes** |
| Q62 | The master key | Given to the server at start (env var or file; cloud KMS later). Without it, the server can't read any Secret, so the backup instructions say to store it apart from the database backup. Rotating it re-wraps the data keys and doesn't touch Secrets. Rotating a Secret keeps its old versions, so a change can be rolled back. | **Yes** |
| Q63 | Getting secrets in | `chub secret import .env --project X --env dev` uploads the values, writes `chub.secrets.json` with names only, and offers to delete the `.env`. The Floorplan-style **Health check** for keys in code gets a new ready-to-paste fix: move the value into the Vault and use the Secret Reference. | **Yes** |
| Q64 | What waits for v2 | (a) A credential **proxy** like Infisical Agent Vault, so HTTP and MCP calls get credentials attached outside the Agent's process (the only way the value never reaches the machine). (b) Short-lived, generated credentials (database users, cloud tokens). (c) Adapters for outside vaults. (d) Blocking outbound network except to allowed hosts. | **Yes** |
