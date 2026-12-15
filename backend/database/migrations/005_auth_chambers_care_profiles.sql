-- 业务身份和舱体绑定独立于 MQTT 接收记录与设备启动会话。
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  login_key TEXT UNIQUE,
  nickname TEXT NOT NULL,
  password_record TEXT,
  wechat_app_id TEXT,
  wechat_openid TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (wechat_app_id, wechat_openid),
  CHECK ((login_key IS NULL) = (password_record IS NULL)),
  CHECK ((wechat_app_id IS NULL) = (wechat_openid IS NULL))
) STRICT;

CREATE TABLE user_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
) STRICT;

CREATE INDEX idx_user_sessions_expiry ON user_sessions (expires_at);

CREATE TABLE chambers (
  id TEXT PRIMARY KEY,
  chamber_code TEXT UNIQUE NOT NULL,
  source TEXT UNIQUE NOT NULL CHECK (source IN ('REAL', 'SIM')),
  nfc_tag_uid TEXT UNIQUE,
  owner_user_id TEXT UNIQUE REFERENCES users (id),
  bound_at TEXT,
  binding_revision INTEGER NOT NULL DEFAULT 1 CHECK (binding_revision >= 1),
  claim_hash TEXT,
  claim_expires_at TEXT,
  CHECK ((owner_user_id IS NULL) = (bound_at IS NULL)),
  CHECK ((claim_hash IS NULL) = (claim_expires_at IS NULL))
) STRICT;

INSERT INTO chambers (id, chamber_code, source)
VALUES ('SS-CHAMBER-B01', 'SS-CHAMBER-B01', 'REAL'), ('SS-DEMO-B01', 'SS-DEMO-B01', 'SIM');

CREATE TABLE plants (
  user_id TEXT PRIMARY KEY REFERENCES users (id),
  plant_name TEXT NOT NULL,
  species TEXT NOT NULL,
  days_together INTEGER NOT NULL DEFAULT 1 CHECK (days_together >= 1),
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE care_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users (id),
  lux_low_threshold INTEGER NOT NULL DEFAULT 2000 CHECK (lux_low_threshold BETWEEN 500 AND 5000 AND lux_low_threshold % 250 = 0),
  soil_dry_threshold_pct INTEGER NOT NULL DEFAULT 30 CHECK (soil_dry_threshold_pct BETWEEN 15 AND 60 AND soil_dry_threshold_pct % 5 = 0),
  water_max_sec INTEGER NOT NULL DEFAULT 3 CHECK (water_max_sec BETWEEN 1 AND 3),
  water_cooldown_sec INTEGER NOT NULL DEFAULT 60 CHECK (water_cooldown_sec BETWEEN 60 AND 600 AND water_cooldown_sec % 60 = 0),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at TEXT NOT NULL
) STRICT;
