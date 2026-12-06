-- A Person signs into chub with their GitHub account (M0-07a); the profile is refreshed on every sign-in.
CREATE TABLE people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  github_user_id bigint NOT NULL UNIQUE,
  login text NOT NULL,
  name text,
  avatar_url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
