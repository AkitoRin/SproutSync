-- 本迁移保留第一版历史数据，但不把缺失 MQTT 元数据的旧记录补造成实时证据。
-- source 进入所有设备身份键，避免 SIM 数据覆盖 REAL 的摘要或快照。

ALTER TABLE devices RENAME TO devices_v1;
ALTER TABLE telemetry_samples RENAME TO telemetry_samples_v1;
ALTER TABLE device_events RENAME TO device_events_v1;
ALTER TABLE device_current_state RENAME TO device_current_state_v1;

CREATE TABLE devices (
  source TEXT NOT NULL CHECK (source IN ('REAL', 'SIM')),
  node_id TEXT NOT NULL,
  role TEXT,
  board_model TEXT,
  extension_board TEXT,
  last_boot_id TEXT,
  last_seen_at TEXT,
  last_seq INTEGER,
  online_status TEXT NOT NULL DEFAULT 'unknown',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source, node_id)
);

CREATE TABLE message_receipts (
  source TEXT NOT NULL,
  node_id TEXT NOT NULL,
  boot_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  topic TEXT NOT NULL,
  canonical_payload TEXT,
  received_at TEXT NOT NULL,
  retained INTEGER,
  qos INTEGER,
  duplicate_flag INTEGER,
  metadata_known INTEGER NOT NULL,
  PRIMARY KEY (source, node_id, boot_id, seq)
);

CREATE TABLE boot_sessions (
  source TEXT NOT NULL,
  node_id TEXT NOT NULL,
  boot_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'retired')),
  first_observed_at TEXT NOT NULL,
  last_observed_at TEXT NOT NULL,
  highest_seq INTEGER NOT NULL,
  retired_at TEXT,
  PRIMARY KEY (source, node_id, boot_id)
);
CREATE UNIQUE INDEX idx_one_observed_session
  ON boot_sessions (source, node_id) WHERE status = 'active';

CREATE TABLE message_conflicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  node_id TEXT NOT NULL,
  boot_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  topic TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL,
  retained INTEGER NOT NULL,
  reason TEXT NOT NULL
);

CREATE TABLE telemetry_samples (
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
  uptime_ms INTEGER,
  quality_json TEXT NOT NULL,
  payload_json TEXT,
  received_at TEXT NOT NULL,
  retained INTEGER,
  metadata_known INTEGER NOT NULL,
  UNIQUE (source, node_id, boot_id, seq)
);

CREATE TABLE device_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id TEXT NOT NULL,
  boot_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  source TEXT NOT NULL,
  event_code TEXT NOT NULL,
  uptime_ms INTEGER,
  quality_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL,
  retained INTEGER,
  metadata_known INTEGER NOT NULL,
  UNIQUE (source, node_id, boot_id, seq)
);

CREATE TABLE state_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  node_id TEXT NOT NULL,
  boot_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  uptime_ms INTEGER,
  quality_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL,
  retained INTEGER,
  metadata_known INTEGER NOT NULL,
  UNIQUE (source, node_id, boot_id, seq)
);

CREATE TABLE device_current_state (
  source TEXT NOT NULL,
  node_id TEXT NOT NULL,
  boot_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  uptime_ms INTEGER,
  quality_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL,
  retained INTEGER,
  metadata_known INTEGER NOT NULL,
  PRIMARY KEY (source, node_id)
);

INSERT INTO telemetry_samples (
  id, node_id, boot_id, seq, source, lux, feedback_lux, soil_raw, soil_pct,
  temperature_c, humidity_pct, pitch_deg, roll_deg, quality_json, received_at, metadata_known
)
SELECT id, node_id, boot_id, seq, source, lux, feedback_lux, soil_raw, soil_pct,
       temperature_c, humidity_pct, pitch_deg, roll_deg, quality_json, received_at, 0
FROM telemetry_samples_v1;

INSERT INTO device_events (
  id, node_id, boot_id, seq, source, event_code, uptime_ms, quality_json,
  payload_json, received_at, metadata_known
)
SELECT id, node_id, boot_id, seq, source, event_code, json_extract(payload_json, '$.uptimeMs'),
       COALESCE(json_extract(payload_json, '$.quality'), '{}'), payload_json, received_at, 0
FROM device_events_v1;

INSERT INTO state_history (
  source, node_id, boot_id, seq, uptime_ms, quality_json, payload_json, received_at, metadata_known
)
SELECT source, node_id, boot_id, seq, json_extract(payload_json, '$.uptimeMs'),
       COALESCE(json_extract(payload_json, '$.quality'), '{}'), payload_json, received_at, 0
FROM device_current_state_v1;

INSERT INTO device_current_state (
  source, node_id, boot_id, seq, uptime_ms, quality_json, payload_json, received_at, metadata_known
)
SELECT source, node_id, boot_id, seq, json_extract(payload_json, '$.uptimeMs'),
       COALESCE(json_extract(payload_json, '$.quality'), '{}'), payload_json, received_at, 0
FROM device_current_state_v1;

-- v1 没有完整原始遥测或 retain 信息；旧身份只能阻止重复，不能验证内容相同。
INSERT OR IGNORE INTO message_receipts (
  source, node_id, boot_id, seq, kind, topic, received_at, metadata_known
)
SELECT source, node_id, boot_id, seq, 'telemetry', 'sproutsync/v1/telemetry/' || node_id,
       received_at, 0 FROM telemetry_samples;
INSERT OR IGNORE INTO message_receipts (
  source, node_id, boot_id, seq, kind, topic, received_at, metadata_known
)
SELECT source, node_id, boot_id, seq, 'event', 'sproutsync/v1/event/' || node_id,
       received_at, 0 FROM device_events;
INSERT OR IGNORE INTO message_receipts (
  source, node_id, boot_id, seq, kind, topic, received_at, metadata_known
)
SELECT source, node_id, boot_id, seq, 'state', 'sproutsync/v1/state/' || node_id,
       received_at, 0 FROM state_history;

-- 迁移仅保留设备静态资料；未知 retain 的历史记录不能重新证明设备在线。
INSERT INTO devices (source, node_id, role, board_model, extension_board, updated_at)
SELECT identities.source, identities.node_id, old.role, old.board_model,
       old.extension_board, COALESCE(old.updated_at, '1970-01-01T00:00:00.000Z')
FROM (
  SELECT source, node_id FROM message_receipts
  UNION
  SELECT 'REAL', node_id FROM devices_v1
    WHERE node_id NOT IN (SELECT node_id FROM message_receipts)
) AS identities
LEFT JOIN devices_v1 AS old ON old.node_id = identities.node_id;

DROP TABLE telemetry_samples_v1;
DROP TABLE device_events_v1;
DROP TABLE device_current_state_v1;
DROP TABLE devices_v1;

CREATE INDEX idx_telemetry_source_node_received
  ON telemetry_samples (source, node_id, received_at DESC);
CREATE INDEX idx_events_source_node_received
  ON device_events (source, node_id, received_at DESC);
CREATE INDEX idx_state_source_node_received
  ON state_history (source, node_id, received_at DESC);
