-- A Project is one repo of a Workspace (M0-08a), identified by GitHub's repo id, so a rename only changes the remote.
-- A repo removed from the installation stays, with status 'removed'.
CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  github_repo_id bigint NOT NULL UNIQUE,
  remote text NOT NULL,
  default_branch text,
  is_private boolean NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX projects_workspace_id_idx ON projects (workspace_id);
