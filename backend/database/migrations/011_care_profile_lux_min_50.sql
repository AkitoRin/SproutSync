-- Widen the light threshold range without changing any saved care settings.
CREATE TABLE care_profiles_v11 (
  user_id TEXT PRIMARY KEY REFERENCES users (id),
  lux_low_threshold INTEGER NOT NULL DEFAULT 2000 CHECK (lux_low_threshold BETWEEN 50 AND 5000 AND lux_low_threshold % 50 = 0),
  soil_dry_threshold_pct INTEGER NOT NULL DEFAULT 30 CHECK (soil_dry_threshold_pct BETWEEN 15 AND 60 AND soil_dry_threshold_pct % 5 = 0),
  water_duration_sec INTEGER NOT NULL DEFAULT 5 CHECK (water_duration_sec BETWEEN 5 AND 60),
  water_cooldown_sec INTEGER NOT NULL DEFAULT 60 CHECK (water_cooldown_sec BETWEEN 60 AND 600 AND water_cooldown_sec % 60 = 0),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at TEXT NOT NULL
) STRICT;

INSERT INTO care_profiles_v11
  (user_id, lux_low_threshold, soil_dry_threshold_pct, water_duration_sec, water_cooldown_sec, revision, updated_at)
SELECT user_id, lux_low_threshold, soil_dry_threshold_pct, water_duration_sec, water_cooldown_sec, revision, updated_at
FROM care_profiles;

DROP TABLE care_profiles;
ALTER TABLE care_profiles_v11 RENAME TO care_profiles;
