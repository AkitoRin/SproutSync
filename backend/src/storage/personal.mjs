import {chinaDayIndex} from '../china-calendar.mjs';

const USER_FIELDS = `id, login_key AS login, nickname, is_demo AS isDemo,
  wechat_openid IS NOT NULL AS wechatBound, avatar_hash AS avatarHash`;
const CHAMBER_FIELDS = `id, chamber_code AS chamberCode, source, nfc_tag_uid AS nfcTagUid, owner_user_id AS ownerUserId,
  bound_at AS boundAt, binding_revision AS bindingRevision, claim_hash AS claimHash, claim_expires_at AS claimExpiresAt`;
const PLANT_FIELDS = `plant_name AS plantName, species, planted_at AS plantedAt, updated_at AS updatedAt`;

function plantSnapshot(row, now) {
  if (!row) return null;
  const diffDays = chinaDayIndex(now) - chinaDayIndex(Date.parse(row.plantedAt));
  return {...row, daysTogether: Math.max(1, diffDays + 1)};
}

/** 业务身份与偏好共用 SQLite 连接和事务，与设备历史使用独立表。 */
export class PersonalStorage {
  constructor(sqlite, clock = Date.now) {
    this.sqlite = sqlite;
    this.database = sqlite.database;
    this.clock = clock;
  }

  transaction(work) { return this.sqlite.transaction(work); }

  findLogin(login) {
    return this.database.prepare(`SELECT ${USER_FIELDS}, password_record AS passwordRecord FROM users WHERE login_key = ?`)
      .get(login);
  }

  createLocalUser({id, login, nickname, passwordRecord, at}) {
    return this.database.prepare(`
      INSERT INTO users (id, login_key, nickname, password_record, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (login_key) DO NOTHING RETURNING ${USER_FIELDS}
    `).get(id, login, nickname, passwordRecord, at, at);
  }

  upsertWechatUser({id, appId, openid, nickname, at}) {
    return this.database.prepare(`
      INSERT INTO users (id, wechat_app_id, wechat_openid, nickname, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (wechat_app_id, wechat_openid) DO UPDATE SET nickname = COALESCE(?, users.nickname),
        updated_at = CASE WHEN ? IS NULL THEN users.updated_at ELSE excluded.updated_at END
      RETURNING ${USER_FIELDS}
    `).get(id, appId, openid, nickname ?? '微信园艺师', at, at, nickname, nickname);
  }

  getDemoUser(at) {
    const id = 'sproutsync-demo';
    this.database.prepare(`
      INSERT INTO users (id, nickname, is_demo, created_at, updated_at) VALUES (?, '演示园艺师', 1, ?, ?)
      ON CONFLICT (id) DO NOTHING
    `).run(id, at, at);
    return this.getUserById(id);
  }

  getUserById(id) {
    return this.database.prepare(`SELECT ${USER_FIELDS} FROM users WHERE id = ?`).get(id);
  }

  updateUserProfile(id, {nickname, avatar}, at) {
    const assignments = ['updated_at = ?'];
    const values = [at];
    if (nickname !== undefined) {
      assignments.push('nickname = ?');
      values.push(nickname);
    }
    if (avatar !== undefined) {
      assignments.push('avatar_mime = ?', 'avatar_bytes = ?', 'avatar_hash = ?');
      values.push(avatar?.mime ?? null, avatar?.bytes ?? null, avatar?.hash ?? null);
    }
    return this.database.prepare(`UPDATE users SET ${assignments.join(', ')} WHERE id = ? RETURNING ${USER_FIELDS}`)
      .get(...values, id);
  }

  getUserAvatar(id) {
    return this.database.prepare(`
      SELECT avatar_mime AS mime, avatar_bytes AS bytes FROM users WHERE id = ? AND avatar_bytes IS NOT NULL
    `).get(id);
  }

  saveSession({tokenHash, userId, at, expiresAt, authMethod = 'LEGACY'}) {
    this.database.prepare('DELETE FROM user_sessions WHERE expires_at <= ?').run(at);
    this.database.prepare(`
      INSERT INTO user_sessions (token_hash, user_id, created_at, expires_at, auth_method) VALUES (?, ?, ?, ?, ?)
    `).run(tokenHash, userId, at, expiresAt, authMethod);
  }

  getSession(tokenHash, now) {
    return this.database.prepare(`
      SELECT ${USER_FIELDS}, auth_method AS authMethod FROM user_sessions JOIN users ON users.id = user_sessions.user_id
      WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?
    `).get(tokenHash, now);
  }

  revokeSession(tokenHash, now) {
    this.database.prepare('UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
      .run(now, tokenHash);
  }

  createQrLogin({ticket, pollSecretHash, confirmCode, at, expiresAt}, removeThrough) {
    this.database.prepare('DELETE FROM qr_web_logins WHERE expires_at <= ?').run(removeThrough);
    this.database.prepare(`
      INSERT INTO qr_web_logins (ticket, poll_secret_hash, confirm_code, created_at, expires_at) VALUES (?, ?, ?, ?, ?)
    `).run(ticket, pollSecretHash, confirmCode, at, expiresAt);
  }

  getQrLogin(ticket) {
    return this.database.prepare(`
      SELECT poll_secret_hash AS pollSecretHash, confirm_code AS confirmCode, state,
        scanned_by_user_id AS scannedByUserId, users.nickname AS scannedByNickname,
        expires_at AS expiresAt, consumed_at AS consumedAt
      FROM qr_web_logins LEFT JOIN users ON users.id = scanned_by_user_id
      WHERE ticket = ?
    `).get(ticket);
  }

  markQrScanned(ticket, userId) {
    this.database.prepare("UPDATE qr_web_logins SET state = 'SCANNED', scanned_by_user_id = ? WHERE ticket = ?")
      .run(userId, ticket);
  }

  decideQrLogin(ticket, userId, state, at) {
    this.database.prepare('UPDATE qr_web_logins SET state = ?, scanned_by_user_id = ?, decided_at = ? WHERE ticket = ?')
      .run(state, userId, at, ticket);
  }

  consumeQrLogin(ticket, at) {
    return this.database.prepare(`
      UPDATE qr_web_logins SET consumed_at = ?
      WHERE ticket = ? AND state = 'CONFIRMED' AND consumed_at IS NULL AND expires_at > ?
    `).run(at, ticket, at).changes === 1;
  }

  provisionRealChamber({uid, claimHash, claimExpiresAt}) {
    if (!uid && !claimHash) return;
    this.transaction(() => {
      if (uid) {
        this.database.prepare("UPDATE chambers SET nfc_tag_uid = ? WHERE source = 'REAL' AND nfc_tag_uid IS NOT ?")
          .run(uid, uid);
      }
      if (claimHash) {
        // 重启遇到同一个码时保留原来的有效期，包括已经核销的码。
        this.database.prepare(`
          UPDATE chambers SET claim_hash = ?, claim_expires_at = ? WHERE source = 'REAL' AND claim_hash IS NOT ?
        `).run(claimHash, claimExpiresAt, claimHash);
      }
    });
  }

  findChamber({code = null, uid = null}) {
    return this.database.prepare(`SELECT ${CHAMBER_FIELDS} FROM chambers WHERE chamber_code = ? OR nfc_tag_uid = ?`)
      .get(code, uid);
  }

  getUserChamber(userId) {
    return this.database.prepare(`SELECT ${CHAMBER_FIELDS} FROM chambers WHERE owner_user_id = ?`).get(userId);
  }

  claimChamber(id, userId, at, consumeClaim) {
    // 跨舱递增，避免用户解绑再绑定另一舱后，迟到的解绑请求命中相同版本。
    return this.database.prepare(`
      UPDATE chambers SET owner_user_id = ?, bound_at = ?, binding_revision = (SELECT max(binding_revision) + 1 FROM chambers),
        claim_expires_at = CASE WHEN ? THEN ? ELSE claim_expires_at END
      WHERE id = ? AND owner_user_id IS NULL
      RETURNING ${CHAMBER_FIELDS}
    `).get(userId, at, Number(consumeClaim), at, id);
  }

  releaseChamber(userId, revision) {
    return this.database.prepare(`
      UPDATE chambers SET owner_user_id = NULL, bound_at = NULL,
        binding_revision = (SELECT max(binding_revision) + 1 FROM chambers)
      WHERE owner_user_id = ? AND binding_revision = ?
    `).run(userId, revision).changes === 1;
  }

  getPlant(userId) {
    const row = this.database.prepare(`SELECT ${PLANT_FIELDS} FROM plants WHERE user_id = ?`).get(userId);
    return plantSnapshot(row, this.clock());
  }

  savePlant(userId, {plantName, species}, at) {
    const row = this.database.prepare(`
      INSERT INTO plants (user_id, plant_name, species, updated_at, planted_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET plant_name = excluded.plant_name,
        species = excluded.species, updated_at = excluded.updated_at
      RETURNING ${PLANT_FIELDS}
    `).get(userId, plantName, species, at, at);
    return plantSnapshot(row, this.clock());
  }

  getCareProfile(userId) {
    return this.database.prepare(`
      SELECT lux_low_threshold AS luxLowThreshold, soil_dry_threshold_pct AS soilDryThresholdPct,
        water_duration_sec AS waterDurationSec, water_cooldown_sec AS waterCooldownSec, revision, updated_at AS updatedAt
      FROM care_profiles WHERE user_id = ?
    `).get(userId);
  }

  saveCareProfile(userId, values, revision, at) {
    this.database.prepare(`
      INSERT INTO care_profiles (user_id, lux_low_threshold, soil_dry_threshold_pct, water_duration_sec, water_cooldown_sec, revision, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET lux_low_threshold = excluded.lux_low_threshold,
        soil_dry_threshold_pct = excluded.soil_dry_threshold_pct, water_duration_sec = excluded.water_duration_sec,
        water_cooldown_sec = excluded.water_cooldown_sec, revision = excluded.revision, updated_at = excluded.updated_at
    `).run(userId, values.luxLowThreshold, values.soilDryThresholdPct, values.waterDurationSec, values.waterCooldownSec, revision, at);
  }
}
