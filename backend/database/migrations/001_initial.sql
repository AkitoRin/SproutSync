-- SproutSync 服务端第一版数据结构。
-- 设备消息的唯一性使用 node_id + boot_id + seq；bootId 可靠性由固件阶段继续完善。

CREATE TABLE IF NOT EXISTS devices (
  node_id TEXT PRIMARY KEY,
  role TEXT,
  board_model TEXT,
  extension_board TEXT,
  last_boot_id TEXT,
  last_seen_at TEXT,
  last_seq INTEGER,
  online_status TEXT NOT NULL DEFAULT 'unknown',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telemetry_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id TEXT NOT NULL,
  boot_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  source TEXT NOT NULL,
  lux REAL,
  feedback_lux REAL,
  soil_raw INTEGER,
  soil_pct REAL,
  temperature_c REAL,
  humidity_pct REAL,
  pitch_deg REAL,
  roll_deg REAL,
  quality_json TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE (node_id, boot_id, seq)
);

CREATE TABLE IF NOT EXISTS device_current_state (
  node_id TEXT PRIMARY KEY,
  boot_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  source TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS device_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id TEXT NOT NULL,
  boot_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  source TEXT NOT NULL,
  event_code TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE (node_id, boot_id, seq)
);

CREATE TABLE IF NOT EXISTS invalid_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL,
  payload_text TEXT NOT NULL,
  errors_json TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telemetry_node_received
  ON telemetry_samples (node_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_node_received
  ON device_events (node_id, received_at DESC);
