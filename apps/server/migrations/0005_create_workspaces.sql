-- A Workspace is one team's space, created when chub's GitHub App is installed on its account or org (M0-08a).
-- Uninstalling or suspending the App only changes the status: nothing is deleted.
CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  github_account_id bigint NOT NULL UNIQUE,
  github_login text NOT NULL,
  account_type text NOT NULL,
  installation_id bigint NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('active', 'suspended', 'uninstalled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
