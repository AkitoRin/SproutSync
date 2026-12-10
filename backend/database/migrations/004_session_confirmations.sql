-- 本机操作者明确选择展示会话的审计；不代表设备时间可信或执行器安全许可。
CREATE TABLE session_confirmations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL CHECK (source IN ('REAL', 'SIM')),
  node_id TEXT NOT NULL,
  previous_boot_id TEXT,
  selected_boot_id TEXT NOT NULL,
  observed_seq INTEGER NOT NULL,
  observed_received_at TEXT NOT NULL,
  confirmed_at TEXT NOT NULL,
  actor TEXT NOT NULL,
  evidence TEXT NOT NULL,
  retired_boots_json TEXT NOT NULL
);
CREATE INDEX idx_session_confirmations_node
  ON session_confirmations (source, node_id, id DESC);
