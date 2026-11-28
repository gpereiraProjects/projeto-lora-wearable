CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('operator', 'technician')),
  password_salt bytea,
  password_hash bytea,
  CHECK ((password_salt IS NULL AND password_hash IS NULL)
      OR (password_salt IS NOT NULL AND password_hash IS NOT NULL
          AND octet_length(password_salt) = 16 AND octet_length(password_hash) = 64))
);

CREATE TABLE IF NOT EXISTS devices (
  id text PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('real', 'simulated')),
  dev_eui text UNIQUE CHECK (dev_eui IS NULL OR (dev_eui ~ '^[0-9A-F]{16}$' AND source = 'real')),
  display_order integer NOT NULL,
  details jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS work_sessions (
  id uuid PRIMARY KEY,
  technician_id text NOT NULL REFERENCES users(id),
  device_id text REFERENCES devices(id),
  started_at timestamptz NOT NULL,
  expected_end_at timestamptz NOT NULL,
  ended_at timestamptz,
  planned_latitude double precision,
  planned_longitude double precision,
  device_associated_at timestamptz,
  display_order integer NOT NULL,
  details jsonb NOT NULL,
  CHECK ((planned_latitude IS NULL AND planned_longitude IS NULL)
      OR (planned_latitude IS NOT NULL AND planned_longitude IS NOT NULL
          AND planned_latitude BETWEEN -90 AND 90 AND planned_longitude BETWEEN -180 AND 180)),
  CHECK (device_associated_at IS NULL OR device_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS work_sessions_active_technician
  ON work_sessions (technician_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS work_sessions_active_device
  ON work_sessions (device_id) WHERE ended_at IS NULL AND device_id IS NOT NULL;
