CREATE TABLE device_commands (
  request_id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users (id),
  chamber_id TEXT,
  action TEXT NOT NULL CHECK (action IN ('WATER_ONCE', 'SET_LIGHT', 'STOP_ALL', 'UPDATE_CONFIG')),
  origin TEXT NOT NULL,
  command_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'running', 'completed', 'rejected', 'failed', 'timeout')),
  reason_code TEXT,
  actual_duration_ms INTEGER,
  safety_mode_after TEXT,
  ack_boot_id TEXT,
  ack_seq INTEGER,
  ack_json TEXT,
  issued_at TEXT NOT NULL,
  acked_at TEXT,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_device_commands_chamber_issued ON device_commands (chamber_id, issued_at DESC);
CREATE INDEX idx_message_conflicts_boot ON message_conflicts (source, node_id, boot_id);
