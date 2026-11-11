-- Additive and repeatable: independent of wearable telemetry and flight adapters.
CREATE TABLE IF NOT EXISTS gps_drones (
  device_id text PRIMARY KEY,
  source text NOT NULL DEFAULT 'esp32-gps' CHECK (source = 'esp32-gps'),
  last_seen timestamptz,
  current_boot_id uuid,
  latest jsonb,
  last_position jsonb
);
INSERT INTO gps_drones(device_id) VALUES ('drone-tt-01') ON CONFLICT DO NOTHING;
-- High water marks survive telemetry retention, so pruning cannot enable replay.
CREATE TABLE IF NOT EXISTS drone_gps_sessions (
  device_id text NOT NULL REFERENCES gps_drones(device_id),
  boot_id uuid NOT NULL,
  last_sequence bigint NOT NULL CHECK (last_sequence BETWEEN 0 AND 4294967295),
  payload_hash text NOT NULL,
  PRIMARY KEY(device_id, boot_id)
);
CREATE TABLE IF NOT EXISTS drone_gps_telemetry (
  device_id text NOT NULL REFERENCES gps_drones(device_id),
  boot_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence BETWEEN 0 AND 4294967295),
  received_at timestamptz NOT NULL,
  gps_timestamp timestamptz,
  fix boolean NOT NULL,
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  altitude double precision CHECK (altitude BETWEEN -1000 AND 50000),
  speed double precision CHECK (speed BETWEEN 0 AND 400),
  satellites integer CHECK (satellites BETWEEN 0 AND 100),
  hdop double precision CHECK (hdop BETWEEN 0 AND 100),
  fix_age_ms integer CHECK (fix_age_ms BETWEEN 0 AND 5000),
  PRIMARY KEY(device_id, boot_id, sequence),
  CHECK ((fix AND latitude IS NOT NULL AND longitude IS NOT NULL AND fix_age_ms IS NOT NULL)
    OR (NOT fix AND latitude IS NULL AND longitude IS NULL AND altitude IS NULL AND speed IS NULL AND hdop IS NULL AND fix_age_ms IS NULL))
);
CREATE INDEX IF NOT EXISTS drone_gps_received_at ON drone_gps_telemetry(received_at);
CREATE INDEX IF NOT EXISTS drone_gps_device_time ON drone_gps_telemetry(device_id, received_at DESC);
