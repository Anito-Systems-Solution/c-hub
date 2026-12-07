-- A `chub login` in progress (M0-09a, RFC 8628 device authorization). Only the SHA-256 hash of the device code is
-- stored, so a database leak hands out no token. The user code is what the Person types; it is only shown, never a
-- credential by itself, because approving it needs a signed-in session.
CREATE TABLE device_authorizations (
  device_code_hash text PRIMARY KEY,
  user_code text NOT NULL UNIQUE,
  machine_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'redeemed')),
  person_id uuid REFERENCES people (id) ON DELETE CASCADE,
  interval_seconds integer NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  last_polled_at timestamptz,
  decided_at timestamptz
);
