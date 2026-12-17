ALTER TABLE users ADD COLUMN avatar_mime TEXT CHECK (avatar_mime IN ('image/png', 'image/jpeg', 'image/webp'));
ALTER TABLE users ADD COLUMN avatar_bytes BLOB CHECK (length(avatar_bytes) BETWEEN 1 AND 262144);
ALTER TABLE users ADD COLUMN avatar_hash TEXT CHECK (
  (avatar_hash IS NULL) = (avatar_mime IS NULL)
  AND (avatar_hash IS NULL) = (avatar_bytes IS NULL)
  AND (avatar_hash IS NULL OR (length(avatar_hash) = 64 AND avatar_hash NOT GLOB '*[^0-9a-f]*'))
);

ALTER TABLE plants ADD COLUMN planted_at TEXT;

UPDATE plants SET planted_at = COALESCE(
  (SELECT bound_at FROM chambers WHERE owner_user_id = plants.user_id),
  plants.updated_at
);
