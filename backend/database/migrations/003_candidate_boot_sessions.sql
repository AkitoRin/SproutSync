-- bootId 无法比较先后，未知会话只作为候选保存，不能依靠到达顺序替换当前会话。
-- 使用前向迁移，保留已经应用 002 的数据库和其中的会话记录。
ALTER TABLE boot_sessions RENAME TO boot_sessions_v2;

CREATE TABLE boot_sessions (
  source TEXT NOT NULL,
  node_id TEXT NOT NULL,
  boot_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'candidate', 'retired')),
  first_observed_at TEXT NOT NULL,
  last_observed_at TEXT NOT NULL,
  highest_seq INTEGER NOT NULL,
  retired_at TEXT,
  PRIMARY KEY (source, node_id, boot_id)
);

INSERT INTO boot_sessions
SELECT source, node_id, boot_id, status, first_observed_at, last_observed_at,
       highest_seq, retired_at FROM boot_sessions_v2;
DROP TABLE boot_sessions_v2;
CREATE UNIQUE INDEX idx_one_observed_session
  ON boot_sessions (source, node_id) WHERE status = 'active';
