CREATE TABLE qr_web_logins (
  ticket TEXT PRIMARY KEY CHECK (length(ticket) = 32),
  poll_secret_hash TEXT NOT NULL CHECK (length(poll_secret_hash) = 64),
  confirm_code TEXT NOT NULL CHECK (length(confirm_code) = 4),
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'SCANNED', 'CONFIRMED', 'REJECTED')),
  scanned_by_user_id TEXT REFERENCES users (id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  decided_at TEXT,
  consumed_at TEXT,
  CHECK ((state = 'PENDING') = (scanned_by_user_id IS NULL)),
  CHECK ((state IN ('CONFIRMED', 'REJECTED')) = (decided_at IS NOT NULL)),
  CHECK (consumed_at IS NULL OR state = 'CONFIRMED')
) STRICT;

CREATE INDEX idx_qr_web_logins_expires_at ON qr_web_logins (expires_at);

ALTER TABLE user_sessions ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'LEGACY'
  CHECK (auth_method IN ('LEGACY', 'PASSWORD', 'WECHAT_MINI', 'QR_WEB', 'DEMO'));
