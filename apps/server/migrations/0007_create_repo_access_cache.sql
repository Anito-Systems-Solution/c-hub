-- What GitHub last said a Person may do in a Project's repo (M0-08b), kept for 5 minutes so a page of Projects
-- doesn't ask GitHub once per Project per load. Only a cache: dropping a row only costs one more GitHub request.
CREATE TABLE repo_access_cache (
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  level text NOT NULL CHECK (level IN ('write', 'read', 'none')),
  checked_at timestamptz NOT NULL,
  PRIMARY KEY (person_id, project_id)
);
