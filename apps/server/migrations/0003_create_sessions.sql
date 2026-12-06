-- A Person's signed-in browser session (M0-07a). Named sign_in_sessions because a Session in GLOSSARY.md is an
-- Agent's working session. Only the SHA-256 hash of the cookie's id is stored, so a database leak signs no one in.
CREATE TABLE sign_in_sessions (
  id_hash text PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL
);
CREATE INDEX sign_in_sessions_person_id_idx ON sign_in_sessions (person_id);
