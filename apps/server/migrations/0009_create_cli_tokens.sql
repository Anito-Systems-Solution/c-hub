-- A Person's CLI token (M0-09a): what `chub login` keeps on a machine instead of any GitHub token (ADR 0008). Only
-- its SHA-256 hash is stored. M6-01c adds expiry, the machine id and revocation as new nullable columns.
CREATE TABLE cli_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  machine_name text NOT NULL,
  created_at timestamptz NOT NULL,
  last_used_at timestamptz NOT NULL
);
CREATE INDEX cli_tokens_person_id_idx ON cli_tokens (person_id);
