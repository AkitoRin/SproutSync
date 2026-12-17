/**
 * SQLite 持久层：按版本顺序执行迁移，保存通过契约校验的设备消息，
 * 提供设备列表、遥测、状态快照的查询；非法报文只进排障表。
 * 数据可信度边界：received_at 是服务端观察时间，观察窗口不等于设备真实在线
 * （LWT 未实现）；bootId 无先后语义，未知会话仅作候选，不替换当前活跃会话。
 * REAL 与 SIM 以 source 参与所有身份键，互相隔离、不覆盖。
 */
import {mkdirSync, readFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {ACK_TOPIC} from '../config.mjs';
import {DeviceCommandStorage} from './device-commands.mjs';

const MIGRATIONS = Object.freeze([
  [1, '001_initial.sql'],
  [2, '002_receipts_and_observed_sessions.sql'],
  [3, '003_candidate_boot_sessions.sql'],
  [4, '004_session_confirmations.sql'],
  [5, '005_auth_chambers_care_profiles.sql'],
  [6, '006_qr_web_login.sql'],
  [7, '007_device_commands.sql'],
  [8, '008_user_avatar_and_plant_start.sql'],
  [9, '009_water_duration.sql'],
  [10, '010_ai_chat_and_memory.sql'],
  [11, '011_care_profile_lux_min_50.sql']
].map(([version, filename]) => ({
  version,
  sql: readFileSync(fileURLToPath(new URL('../../database/migrations/' + filename, import.meta.url)), 'utf8')
})));

const NODE_ROLES = Object.freeze({A: 'collector', B: 'executor', C: 'maintenance'});
const DEFAULT_OBSERVATION_WINDOW_MS = 30_000;
export const ONLINE_SESSION_WINDOW_MS = 60_000;
const nullable = value => value === null || value === undefined ? null : value;
const retainedValue = value => value === null ? null : Boolean(value);

const sessionSummary = `
  SELECT session.source, session.node_id AS nodeId, session.boot_id AS bootId,
         session.status, session.highest_seq AS highestSeq,
         session.first_observed_at AS firstObservedAt, session.last_observed_at AS lastObservedAt,
         receipt.received_at AS latestLiveReceivedAt
  FROM boot_sessions AS session
  LEFT JOIN message_receipts AS receipt
    ON receipt.source = session.source AND receipt.node_id = session.node_id
      AND receipt.boot_id = session.boot_id AND receipt.seq = session.highest_seq
      AND receipt.metadata_known = 1 AND receipt.retained = 0
`;

/** 统一对象键顺序，避免同一 JSON 仅因字段排列不同被误判为内容冲突。 */
function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort()
      .map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function sourceOption(options = {}) {
  const source = typeof options === 'string' ? options : options.source ?? 'REAL';
  if (source !== 'REAL' && source !== 'SIM') throw new TypeError('source 必须是 REAL 或 SIM');
  return source;
}

function utcTimestamp(value) {
  const timestamp = new Date(value);
  if (!Number.isFinite(timestamp.getTime())) throw new TypeError('receivedAt 必须是有效的服务端接收时间');
  return timestamp.toISOString();
}

function confirmationAudit({evidence, actor, confirmedAt}) {
  evidence = evidence?.trim();
  actor = actor?.trim();
  if (!evidence || evidence.length > 1024 || !actor || actor.length > 64) {
    throw new TypeError('必须提供有界的现场依据 evidence 和操作者 actor；不要填写密码');
  }
  return {evidence, actor, confirmedAt: utcTimestamp(confirmedAt ?? Date.now())};
}

/** MQTT 标志来自入站报文元数据，不从设备自行声明的 JSON 推断。 */
function packetMetadata(metadata = {}) {
  if (metadata.retain !== undefined && typeof metadata.retain !== 'boolean') {
    throw new TypeError('metadata.retain 必须是布尔值');
  }
  if (metadata.dup !== undefined && typeof metadata.dup !== 'boolean') {
    throw new TypeError('metadata.dup 必须是布尔值');
  }
  const qos = metadata.qos ?? 0;
  if (![0, 1, 2].includes(qos)) throw new TypeError('metadata.qos 必须是 0、1 或 2');
  return {retain: metadata.retain ?? false, qos, dup: metadata.dup ?? false};
}

/**
 * 计算服务端观察窗口；它不能证明设备采样时间，也不授予执行器控制可信度。
 *
 * 30 秒仅是可配置的展示窗口。retained、旧会话、未来时间或窗口外记录均为 stale。
 */
function observationFlags(row, options, sessionCurrent) {
  const now = options.now === undefined ? Date.now() : new Date(options.now).getTime();
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_OBSERVATION_WINDOW_MS;
  if (!Number.isFinite(now) || !Number.isFinite(maxAgeMs) || maxAgeMs < 0) {
    throw new TypeError('now 和 maxAgeMs 必须是有效的时间及非负观察窗口');
  }
  const received = Date.parse(row.receivedAt ?? row.lastSeenAt);
  const ageMs = Number.isFinite(received) ? now - received : null;
  const retained = retainedValue(row.retained ?? null);
  const withinWindow = ageMs !== null && ageMs >= 0 && ageMs <= maxAgeMs;
  const sessionConflict = row.sessionConflict === 1;
  const observedFresh = withinWindow && sessionCurrent && !sessionConflict && retained === false && row.metadataKnown === 1;
  return {
    retained, ageMs, maxAgeMs, stale: !observedFresh, observedFresh, sessionCurrent, sessionConflict,
    freshnessBasis: 'server_received_at',
    timeTrusted: false, generatedAtVerified: false, trustedForControl: false, safetyConfirmed: false
  };
}

/** 保留旧 JSON 字段，同时提供便于 REST 调用方使用的质量对象和 MQTT 标志。 */
function historyRow(row) {
  const {qos, duplicateFlag, ...result} = row;
  const retain = retainedValue(row.retained);
  return {
    ...result, retained: retain, retain, quality: JSON.parse(row.qualityJson),
    metadata: {retain, qos: qos ?? null, dup: duplicateFlag === null || duplicateFlag === undefined
      ? null : Boolean(duplicateFlag), known: row.metadataKnown === 1}
  };
}

/** SQLite 读写层：契约校验在入口执行；去重、会话观察和历史写入在一个事务内完成。 */
export class SqliteStorage {
  constructor(databasePath = ':memory:') {
    if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), {recursive: true});
    this.database = new DatabaseSync(databasePath);
    this.database.exec('PRAGMA foreign_keys = ON;');
    this.database.exec('PRAGMA busy_timeout = 3000;');
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      )
    `);
    this.applyMigrations();
    this.commands = new DeviceCommandStorage(this.database);
  }

  /** 按版本顺序执行迁移；失败时数据库仍保持迁移前状态。 */
  applyMigrations() {
    for (const migration of MIGRATIONS) {
      if (this.database.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(migration.version)) continue;
      this.transaction(() => {
        this.database.exec(migration.sql);
        this.database.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
          .run(migration.version, new Date().toISOString());
      });
    }
  }

  /** 同步 SQLite 事务中的任何一步失败时，回滚 receipt、历史和设备摘要。 */
  transaction(work) {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  /**
   * 保存已通过 Topic、Schema 和身份语义校验的消息。
   *
   * @param {string} topic 已通过契约校验的 MQTT Topic。
   * @param {object} message 已校验的 telemetry、state、event 或 ack 消息。
   * @param {string} receivedAt 服务端 UTC 接收时间，与设备 uptimeMs 分开保存。
   * @param {{retain?: boolean, qos?: number, dup?: boolean}} metadata MQTT 入站标志。
   * @returns {object} outcome 明确区分 accepted、duplicate、conflict、retained 等结果。
   */
  saveValidMessage(topic, message, receivedAt = new Date().toISOString(), metadata = {}) {
    if (!['telemetry', 'state', 'event', 'ack'].includes(message.kind) ||
        (message.kind === 'ack' && (topic !== ACK_TOPIC || message.senderId !== 'B'))) {
      throw new TypeError('存储入口只接收设备上报或 B 的回执');
    }
    const source = sourceOption({source: message.source});
    if (!message.bootId || !message.senderId || !Number.isSafeInteger(message.seq) || message.seq < 0) {
      throw new TypeError('消息缺少有效的节点、启动会话或序号');
    }
    const timestamp = utcTimestamp(receivedAt);
    const packet = packetMetadata(metadata);
    const payloadJson = canonicalJson(message);
    const identity = [source, message.senderId, message.bootId, message.seq];

    return this.transaction(() => {
      const receipt = this.database.prepare(`
        SELECT topic, canonical_payload AS payloadJson FROM message_receipts
        WHERE source = ? AND node_id = ? AND boot_id = ? AND seq = ?
      `).get(...identity);
      if (receipt) {
        if (receipt.payloadJson === null) {
          return {outcome: 'legacy_identity_unverifiable', stored: false, freshnessAdvanced: false};
        }
        if (receipt.topic === topic && receipt.payloadJson === payloadJson) {
          return {outcome: 'duplicate', stored: false, freshnessAdvanced: false};
        }
        const conflict = this.database.prepare(`
          INSERT INTO message_conflicts (
            source, node_id, boot_id, seq, topic, payload_json, received_at, retained, reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(...identity, topic, payloadJson, timestamp, Number(packet.retain), 'identity_payload_conflict');
        return {outcome: 'conflict', stored: false, freshnessAdvanced: false, conflictId: Number(conflict.lastInsertRowid)};
      }

      this.database.prepare(`
        INSERT INTO message_receipts (
          source, node_id, boot_id, seq, kind, topic, canonical_payload,
          received_at, retained, qos, duplicate_flag, metadata_known
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(...identity, message.kind, topic, payloadJson, timestamp, Number(packet.retain), packet.qos, Number(packet.dup));
      if (message.kind === 'ack') {
        // 回执占用同一序号命名空间，设备摘要仍以遥测、状态和事件为依据。
        const command = packet.retain ? null : this.commands.applyAck(message, payloadJson, timestamp);
        return {outcome: packet.retain ? 'retained' : 'accepted', stored: true, freshnessAdvanced: false, command};
      }
      this.saveHistory(message, payloadJson, timestamp, packet);
      if (packet.retain) return {outcome: 'retained', stored: true, freshnessAdvanced: false};

      const session = this.observeSession(message, timestamp);
      if (session.outcome === 'retired_session' || session.outcome === 'candidate_session') {
        return {outcome: session.outcome, stored: true, freshnessAdvanced: false, currentStateAdvanced: false};
      }

      // 状态投影按自身 seq 更新；较新的遥测不应挡住同会话较新的状态快照。
      // 全局高水位较低的状态仍不会刷新 devices 的 last_seen/last_seq。
      let currentStateAdvanced = false;
      const confirmation = this.database.prepare(`
        SELECT observed_seq AS seq FROM session_confirmations
        WHERE source = ? AND node_id = ? AND selected_boot_id = ? ORDER BY id DESC LIMIT 1
      `).get(source, message.senderId, message.bootId);
      // 人工确认前的排队快照不能在确认后才到达并变成“最新”；必须等待确认点之后的新状态。
      if (message.kind === 'state' && (!confirmation || message.seq > confirmation.seq)) {
        const promoted = this.database.prepare(`
          INSERT INTO device_current_state (
            source, node_id, boot_id, seq, uptime_ms, quality_json,
            payload_json, received_at, retained, metadata_known
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
          ON CONFLICT(source, node_id) DO UPDATE SET
            boot_id = excluded.boot_id, seq = excluded.seq, uptime_ms = excluded.uptime_ms,
            quality_json = excluded.quality_json, payload_json = excluded.payload_json,
            received_at = excluded.received_at, retained = 0, metadata_known = 1
          WHERE device_current_state.boot_id != excluded.boot_id
             OR device_current_state.seq < excluded.seq OR device_current_state.metadata_known = 0
        `).run(...identity, message.uptimeMs, canonicalJson(message.quality ?? {}), payloadJson, timestamp);
        currentStateAdvanced = promoted.changes > 0;
      }
      if (!session.advance) return {outcome: session.outcome, stored: true, freshnessAdvanced: false, currentStateAdvanced};
      return {
        outcome: 'accepted', stored: true, freshnessAdvanced: true, currentStateAdvanced,
        sessionChanged: false, sessionOrder: 'explicit_confirmation_required_for_new_boot'
      };
    });
  }

  /** 所有首次见到的消息均可进入历史，乱序和 retained 不因此成为当前状态。 */
  saveHistory(message, payloadJson, receivedAt, packet) {
    const {senderId: nodeId, source, bootId, seq, uptimeMs} = message;
    const qualityJson = canonicalJson(message.quality ?? {});
    if (message.kind === 'telemetry') {
      const data = message.data;
      this.database.prepare(`
        INSERT INTO telemetry_samples (
          source, node_id, boot_id, seq, lux, feedback_lux, soil_raw, soil_pct,
          temperature_c, humidity_pct, pitch_deg, roll_deg, uptime_ms,
          quality_json, payload_json, received_at, retained, metadata_known
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        source, nodeId, bootId, seq, nullable(data.lux), nullable(data.feedbackLux), nullable(data.soilRaw),
        nullable(data.soilMoisturePct), nullable(data.temperatureC), nullable(data.humidityPct),
        nullable(data.pitchDeg), nullable(data.rollDeg), uptimeMs, qualityJson, payloadJson,
        receivedAt, Number(packet.retain)
      );
    } else if (message.kind === 'event') {
      this.database.prepare(`
        INSERT INTO device_events (
          source, node_id, boot_id, seq, event_code, uptime_ms,
          quality_json, payload_json, received_at, retained, metadata_known
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(source, nodeId, bootId, seq, message.data.eventCode, uptimeMs,
        qualityJson, payloadJson, receivedAt, Number(packet.retain));
    } else {
      this.database.prepare(`
        INSERT INTO state_history (
          source, node_id, boot_id, seq, uptime_ms, quality_json,
          payload_json, received_at, retained, metadata_known
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(source, nodeId, bootId, seq, uptimeMs, qualityJson, payloadJson, receivedAt, Number(packet.retain));
    }
  }

  /**
   * 同一 boot 内只接受更大的 seq；退役 boot 永不重新激活。
   * 已有 active 时，未知 boot 仅成为候选，不改变当前会话、摘要和快照。
   */
  observeSession(message, receivedAt) {
    const identity = [message.source, message.senderId];
    const known = this.database.prepare(`
      SELECT status, highest_seq AS highestSeq FROM boot_sessions
      WHERE source = ? AND node_id = ? AND boot_id = ?
    `).get(...identity, message.bootId);
    if (known?.status === 'retired') return {advance: false, outcome: 'retired_session'};
    if (known?.status === 'active' && message.seq <= known.highestSeq) return {advance: false, outcome: 'out_of_order'};

    const active = this.database.prepare(`
      SELECT boot_id AS bootId FROM boot_sessions WHERE source = ? AND node_id = ? AND status = 'active'
    `).get(...identity);
    if (known?.status === 'candidate' || (active && active.bootId !== message.bootId)) {
      this.database.prepare(`
        INSERT INTO boot_sessions (
          source, node_id, boot_id, status, first_observed_at, last_observed_at, highest_seq
        ) VALUES (?, ?, ?, 'candidate', ?, ?, ?)
        ON CONFLICT(source, node_id, boot_id) DO UPDATE SET
          highest_seq = MAX(boot_sessions.highest_seq, excluded.highest_seq),
          last_observed_at = MAX(boot_sessions.last_observed_at, excluded.last_observed_at)
      `).run(...identity, message.bootId, receivedAt, receivedAt, message.seq);
      return {advance: false, outcome: 'candidate_session'};
    }
    this.database.prepare(`
      INSERT INTO boot_sessions (
        source, node_id, boot_id, status, first_observed_at, last_observed_at, highest_seq
      ) VALUES (?, ?, ?, 'active', ?, ?, ?)
      ON CONFLICT(source, node_id, boot_id) DO UPDATE SET
        last_observed_at = excluded.last_observed_at, highest_seq = excluded.highest_seq
    `).run(...identity, message.bootId, receivedAt, receivedAt, message.seq);

    // 同会话接收时间不倒退；新会话的 seq 允许重新从 0 开始。
    this.database.prepare(`
      INSERT INTO devices (
        source, node_id, role, last_boot_id, last_seen_at, last_seq, online_status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'seen', ?)
      ON CONFLICT(source, node_id) DO UPDATE SET
        last_boot_id = excluded.last_boot_id, last_seq = excluded.last_seq,
        last_seen_at = CASE WHEN devices.last_seen_at > excluded.last_seen_at
                           THEN devices.last_seen_at ELSE excluded.last_seen_at END,
        online_status = 'seen', updated_at = excluded.updated_at
    `).run(...identity, NODE_ROLES[message.senderId] ?? 'unknown', message.bootId, receivedAt, message.seq, receivedAt);
    return {advance: true};
  }

  /** 列出某个节点的启动会话及非 retained 最高序号观测，供本机串口核对。 */
  listObservedSessions(nodeId, options = {}) {
    if (!['A', 'B', 'C'].includes(nodeId)) throw new TypeError('nodeId 必须是 A、B 或 C');
    return this.database.prepare(`
      ${sessionSummary}
      WHERE session.source = ? AND session.node_id = ?
      ORDER BY session.first_observed_at, session.boot_id
    `).all(sourceOption(options), nodeId).map(row => ({...row}));
  }

  listActiveSessions(options = {}) {
    return this.database.prepare(`
      ${sessionSummary}
      WHERE session.source = ? AND session.status = 'active' ORDER BY session.node_id
    `).all(sourceOption(options));
  }

  /** 最高序号的原始接收时间决定候选资格，低序号补报和重复投递不能延长窗口。 */
  listFreshCandidates(options = {}) {
    const now = utcTimestamp(options.now ?? Date.now());
    const earliest = utcTimestamp(Date.parse(now) - ONLINE_SESSION_WINDOW_MS);
    return this.database.prepare(`
      ${sessionSummary}
      WHERE session.source = ? AND session.status = 'candidate'
        AND receipt.canonical_payload IS NOT NULL AND receipt.received_at BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM message_conflicts AS conflict
                        WHERE conflict.source = session.source AND conflict.node_id = session.node_id
                          AND conflict.boot_id = session.boot_id)
      ORDER BY receipt.received_at DESC, session.first_observed_at DESC, session.boot_id
    `).all(sourceOption(options), earliest, now);
  }

  /**
   * 根据操作者的物理/串口证据显式选择展示会话，不由网络消息自动调用。
   *
   * @param {string} nodeId 节点身份。
   * @param {string} bootId 必须与现场串口匹配的候选 bootId。
   * @param {object} options source、expectedActiveBootId、expectedSeq、evidence、actor 和 confirmedAt。
   * @returns {object} 确认结果与审计 ID；拒绝或事务失败均不修改会话。
   *
   * 最后一次接收须在30秒展示窗口内；这不证明设备生成时间可信。
   * 不提升已保存的历史 state，下一条 seq 超过确认点的 state 才能形成新快照。
   */
  confirmObservedSession(nodeId, bootId, options = {}) {
    const source = sourceOption(options);
    if (!['A', 'B', 'C'].includes(nodeId) || typeof bootId !== 'string' || !bootId.trim()) {
      throw new TypeError('必须指定有效 nodeId 和候选 bootId');
    }
    if (!Object.hasOwn(options, 'expectedActiveBootId') ||
        !(options.expectedActiveBootId === null || typeof options.expectedActiveBootId === 'string')) {
      throw new TypeError('必须提供 expectedActiveBootId，以防会话已被其他操作改变');
    }
    if (!Number.isSafeInteger(options.expectedSeq) || options.expectedSeq < 0) {
      throw new TypeError('必须提供刚核对的 expectedSeq');
    }
    const audit = confirmationAudit(options);
    return this.transaction(() => this.#confirmSession(nodeId, bootId, {
      source, ...audit, expectedActiveBootId: options.expectedActiveBootId, expectedSeq: options.expectedSeq,
      maxAgeMs: DEFAULT_OBSERVATION_WINDOW_MS
    }));
  }

  /** 在同一事务内选择和确认全部目标节点，任何审计写入失败都会回滚整批。 */
  confirmOnlineSessions(nodes, options) {
    const source = 'REAL';
    const audit = confirmationAudit(options);
    return this.transaction(() => {
      const fresh = this.listFreshCandidates({source, now: audit.confirmedAt});
      const active = this.listActiveSessions({source});
      return nodes.map(nodeId => {
        const candidate = fresh.find(session => session.nodeId === nodeId);
        if (!candidate) return {nodeId, outcome: 'no_fresh_candidate', confirmed: false};
        return {nodeId, ...this.#confirmSession(nodeId, candidate.bootId, {
          source, ...audit, expectedActiveBootId: active.find(session => session.nodeId === nodeId)?.bootId ?? null,
          expectedSeq: candidate.highestSeq, maxAgeMs: ONLINE_SESSION_WINDOW_MS
        })};
      });
    });
  }

  #confirmSession(nodeId, bootId, {source, expectedActiveBootId, expectedSeq, maxAgeMs, confirmedAt, actor, evidence}) {
    const active = this.database.prepare(`
      SELECT boot_id AS bootId FROM boot_sessions WHERE source = ? AND node_id = ? AND status = 'active'
    `).get(source, nodeId);
    if ((active?.bootId ?? null) !== expectedActiveBootId) {
      return {outcome: 'active_session_changed', confirmed: false};
    }
    const candidate = this.database.prepare(`
      SELECT status, highest_seq AS seq FROM boot_sessions WHERE source = ? AND node_id = ? AND boot_id = ?
    `).get(source, nodeId, bootId);
    if (!candidate || candidate.status !== 'candidate') {
      return {outcome: candidate?.status === 'active' ? 'already_active' : 'not_candidate', confirmed: false};
    }
    if (candidate.seq !== expectedSeq) return {outcome: 'candidate_changed', confirmed: false};
    const receipt = this.database.prepare(`
      SELECT received_at AS receivedAt FROM message_receipts
      WHERE source = ? AND node_id = ? AND boot_id = ? AND seq = ?
        AND retained = 0 AND metadata_known = 1 AND canonical_payload IS NOT NULL
    `).get(source, nodeId, bootId, candidate.seq);
    const ageMs = receipt ? Date.parse(confirmedAt) - Date.parse(receipt.receivedAt) : NaN;
    if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > maxAgeMs) {
      return {outcome: 'candidate_not_recent', confirmed: false};
    }
    if (this.database.prepare(`
      SELECT 1 FROM message_conflicts WHERE source = ? AND node_id = ? AND boot_id = ? LIMIT 1
    `).get(source, nodeId, bootId)) return {outcome: 'identity_conflict', confirmed: false};
    const retiredBoots = this.database.prepare(`
      SELECT boot_id AS bootId, status FROM boot_sessions WHERE source = ? AND node_id = ?
        AND status IN ('active', 'candidate') AND boot_id != ?
    `).all(source, nodeId, bootId);
    this.database.prepare(`
      UPDATE boot_sessions SET status = 'retired', retired_at = ?
      WHERE source = ? AND node_id = ? AND status IN ('active', 'candidate') AND boot_id != ?
    `).run(confirmedAt, source, nodeId, bootId);
    this.database.prepare(`
      UPDATE boot_sessions SET status = 'active' WHERE source = ? AND node_id = ? AND boot_id = ?
    `).run(source, nodeId, bootId);
    // 摘要保留原报文接收时间。确认之后的新状态仍须超过确认序号。
    this.database.prepare(`
      UPDATE devices SET last_boot_id = ?, last_seq = ?, last_seen_at = ?,
        online_status = 'seen', updated_at = ? WHERE source = ? AND node_id = ?
    `).run(bootId, candidate.seq, receipt.receivedAt, confirmedAt, source, nodeId);
    const audit = this.database.prepare(`
      INSERT INTO session_confirmations (
        source, node_id, previous_boot_id, selected_boot_id, observed_seq,
        observed_received_at, confirmed_at, actor, evidence, retired_boots_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(source, nodeId, active?.bootId ?? null, bootId, candidate.seq,
      receipt.receivedAt, confirmedAt, actor, evidence, JSON.stringify(retiredBoots));
    return {
      outcome: 'confirmed', confirmed: true, source, nodeId, bootId,
      auditId: Number(audit.lastInsertRowid), observedSeq: candidate.seq,
      observedReceivedAt: receipt.receivedAt, retiredBoots,
      safetyConfirmed: false, timeTrusted: false
    };
  }

  /** 非法报文单独保存，不接触 receipt、会话、设备摘要或业务表。 */
  saveInvalidMessage(topic, payloadText, errors, receivedAt = new Date().toISOString()) {
    this.database.prepare(`
      INSERT INTO invalid_messages (topic, payload_text, errors_json, received_at) VALUES (?, ?, ?, ?)
    `).run(topic, payloadText, JSON.stringify(errors), utcTimestamp(receivedAt));
  }

  /** 设备摘要默认只查询 REAL；seen 只是服务端近期观察，不等同 MQTT 在线。 */
  listDevices(options = {}) {
    const source = sourceOption(options);
    return this.database.prepare(`
      SELECT device.source, device.node_id AS nodeId, role, board_model AS boardModel,
             extension_board AS extensionBoard, last_boot_id AS lastBootId,
             last_seen_at AS lastSeenAt, last_seq AS lastSeq,
             online_status AS onlineStatus, updated_at AS updatedAt,
             active.boot_id AS activeBootId,
             EXISTS (SELECT 1 FROM boot_sessions AS candidate
                     WHERE candidate.source = device.source AND candidate.node_id = device.node_id
                       AND candidate.status = 'candidate') AS sessionConflict
      FROM devices AS device
      LEFT JOIN boot_sessions AS active ON active.source = device.source
        AND active.node_id = device.node_id AND active.status = 'active'
      WHERE device.source = ? ORDER BY device.node_id
    `).all(source).map(row => {
      const flags = observationFlags({...row, retained: row.lastSeenAt === null ? null : 0,
        metadataKnown: row.lastSeenAt === null ? 0 : 1}, options,
      row.lastBootId !== null && row.lastBootId === row.activeBootId);
      return {...row, ...flags, onlineStatus: row.lastSeenAt === null ? 'unknown' : flags.stale ? 'stale' : 'seen', onlineConfirmed: false};
    });
  }

  /** 历史查询保留 null、质量、uptime 和 retain；默认 REAL，可显式选择 SIM。 */
  listTelemetry(nodeId, limit = 50, options = {}) {
    if (limit !== null && typeof limit === 'object') {
      options = limit;
      limit = options.limit ?? 50;
    }
    const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 200);
    return this.database.prepare(`
      SELECT sample.node_id AS nodeId, sample.boot_id AS bootId, sample.seq, sample.source,
             lux, feedback_lux AS feedbackLux, soil_raw AS soilRaw,
             soil_pct AS soilMoisturePct, temperature_c AS temperatureC,
             humidity_pct AS humidityPct, pitch_deg AS pitchDeg, roll_deg AS rollDeg,
             uptime_ms AS uptimeMs, quality_json AS qualityJson, payload_json AS payloadJson,
             sample.received_at AS receivedAt, sample.retained, sample.metadata_known AS metadataKnown,
             receipt.qos, receipt.duplicate_flag AS duplicateFlag
      FROM telemetry_samples AS sample
      LEFT JOIN message_receipts AS receipt ON receipt.source = sample.source
        AND receipt.node_id = sample.node_id AND receipt.boot_id = sample.boot_id AND receipt.seq = sample.seq
      WHERE sample.node_id = ? AND sample.source = ?
      ORDER BY sample.received_at DESC, sample.id DESC LIMIT ?
    `).all(nodeId, sourceOption(options), safeLimit)
      .map(historyRow);
  }

  /** 最新收到的遥测仍保留会话与接收窗口约束，供 AI 上下文使用。 */
  getLatestTelemetry(options = {}) {
    const devices = this.listDevices(options);
    const hasNewerSequence = this.database.prepare(`
      SELECT 1 FROM telemetry_samples
      WHERE source = ? AND node_id = ? AND boot_id = ? AND seq > ? AND retained = 0
      LIMIT 1
    `);
    return Object.fromEntries(Object.keys(NODE_ROLES).map(nodeId => {
      const [sample] = this.listTelemetry(nodeId, 1, options);
      if (!sample) return [nodeId, null];
      const device = devices.find(item => item.nodeId === nodeId);
      const flags = observationFlags({...sample, sessionConflict: Number(device?.sessionConflict)},
        options, sample.bootId === device?.activeBootId);
      if (flags.observedFresh && hasNewerSequence.get(sample.source, nodeId, sample.bootId, sample.seq)) {
        flags.observedFresh = false;
        flags.stale = true;
      }
      return [nodeId, {...sample, ...flags}];
    }));
  }

  /**
   * 返回最近被提升的状态快照及观察标记，保留旧 nodeId/bootId/seq/payloadJson 接口。
   * 历史 CLOSED 即使在窗口内也不是控制授权；未实现设备生成时间证明或 LWT。
   */
  getCurrentState(nodeId, options = {}) {
    const row = this.database.prepare(`
      SELECT state.node_id AS nodeId, state.boot_id AS bootId, state.seq, state.source,
             state.uptime_ms AS uptimeMs, state.quality_json AS qualityJson,
             state.payload_json AS payloadJson, state.received_at AS receivedAt,
             state.retained, state.metadata_known AS metadataKnown,
             active.boot_id AS observedBootId, receipt.qos, receipt.duplicate_flag AS duplicateFlag,
             EXISTS (SELECT 1 FROM boot_sessions AS candidate
                     WHERE candidate.source = state.source AND candidate.node_id = state.node_id
                       AND candidate.status = 'candidate') AS sessionConflict
      FROM device_current_state AS state
      LEFT JOIN devices AS device ON device.node_id = state.node_id AND device.source = state.source
      LEFT JOIN boot_sessions AS active ON active.source = state.source
        AND active.node_id = state.node_id AND active.status = 'active'
      LEFT JOIN message_receipts AS receipt ON receipt.source = state.source
        AND receipt.node_id = state.node_id AND receipt.boot_id = state.boot_id AND receipt.seq = state.seq
      WHERE state.node_id = ? AND state.source = ?
    `).get(nodeId, sourceOption(options));
    if (!row) return null;
    const {observedBootId, ...result} = row;
    return {...historyRow(result), ...observationFlags(row, options, row.bootId === observedBootId)};
  }

  /** 花盆姿态由 C 的独立事件更新，最近有效姿态持续到下一次转换或 C 失去近期有效观测。 */
  getPotTiltState(options = {}) {
    const row = this.database.prepare(`
      SELECT pose.boot_id AS bootId, pose.seq, pose.event_code AS eventCode, pose.received_at AS eventAt,
             device.last_seen_at AS receivedAt, latest.metadata_known AS metadataKnown, latest.retained,
             json_extract(latest.canonical_payload, '$.quality.imu') AS imu,
             EXISTS (SELECT 1 FROM boot_sessions AS candidate
                     WHERE candidate.source = pose.source AND candidate.node_id = pose.node_id
                       AND candidate.status = 'candidate') AS sessionConflict,
             EXISTS (SELECT 1 FROM message_conflicts AS conflict
                     WHERE conflict.source = pose.source AND conflict.node_id = pose.node_id
                       AND conflict.boot_id = pose.boot_id AND conflict.seq = pose.seq) AS eventConflict
      FROM device_events AS pose
      JOIN boot_sessions AS active ON active.source = pose.source AND active.node_id = pose.node_id
        AND active.boot_id = pose.boot_id AND active.status = 'active'
      JOIN devices AS device ON device.source = pose.source AND device.node_id = pose.node_id
        AND device.last_boot_id = pose.boot_id
      JOIN message_receipts AS latest ON latest.source = device.source AND latest.node_id = device.node_id
        AND latest.boot_id = device.last_boot_id AND latest.seq = device.last_seq
      WHERE pose.source = ? AND pose.node_id = 'C' AND pose.metadata_known = 1 AND pose.retained = 0
        AND pose.event_code IN ('POT_TIPPED', 'POT_UPRIGHT')
        AND json_extract(pose.quality_json, '$.imu') = 'ok'
        AND json_type(pose.payload_json, '$.data.pitchDeg') IN ('integer', 'real')
        AND json_type(pose.payload_json, '$.data.rollDeg') IN ('integer', 'real')
        AND pose.seq > COALESCE((SELECT confirmation.observed_seq FROM session_confirmations AS confirmation
                                 WHERE confirmation.source = pose.source AND confirmation.node_id = pose.node_id
                                   AND confirmation.selected_boot_id = pose.boot_id
                                 ORDER BY confirmation.id DESC LIMIT 1), -1)
      ORDER BY pose.seq DESC LIMIT 1
    `).get(sourceOption(options));
    if (!row) return null;
    const {bootId, seq, eventCode, eventAt, receivedAt, imu, eventConflict} = row;
    const reportedState = eventCode === 'POT_TIPPED' ? 'TIPPED' : 'UPRIGHT';
    const fresh = observationFlags(row, options, true).observedFresh &&
      eventAt <= receivedAt && imu === 'ok' && !eventConflict;
    return {bootId, seq, eventCode, reportedState, state: fresh ? reportedState : 'UNKNOWN', observedAt: eventAt};
  }

  /** 在 SQLite 中聚合整个日期窗口，历史图表不受单设备分页上限影响。 */
  listDailyCareTelemetry({source, from, through, dateModifier, soilMin, soilMax}) {
    return this.database.prepare(`
      WITH readings AS (
        SELECT date(received_at, ?) AS day,
               CASE WHEN node_id = 'A' AND lux >= 0 AND json_extract(quality_json, '$.lux') = 'ok'
                    THEN lux END AS aLux,
               CASE WHEN node_id = 'B' AND feedback_lux >= 0 AND json_extract(quality_json, '$.feedbackLux') = 'ok'
                    THEN feedback_lux END AS bLux,
               CASE WHEN node_id = 'A' AND soil_pct BETWEEN 0 AND 100 AND json_extract(quality_json, '$.soil') = 'ok'
                    THEN soil_pct END AS soil,
               node_id = 'A' AND json_extract(quality_json, '$.soil') = 'not_installed' AS soilMissing
        FROM telemetry_samples
        WHERE source = ? AND node_id IN ('A', 'B') AND received_at BETWEEN ? AND ? AND retained IS NOT 1
      )
      SELECT day, avg(aLux) AS aLux, count(aLux) AS aCount, avg(bLux) AS bLux, count(bLux) AS bCount,
             avg(soil) AS soil, count(soil) AS soilCount, count(CASE WHEN soil BETWEEN ? AND ? THEN 1 END) AS comfortable,
             count(CASE WHEN soilMissing THEN 1 END) AS soilMissingCount
      FROM readings GROUP BY day
    `).all(dateModifier, sourceOption({source}), utcTimestamp(from), utcTimestamp(through), soilMin, soilMax);
  }

  /** 守护评分使用带已知 MQTT 标志的非 retained 状态和故障事件。 */
  iterateCareGuard({source, from, through}) {
    const range = [sourceOption({source}), utcTimestamp(from), utcTimestamp(through)];
    return this.database.prepare(`
      SELECT node_id AS nodeId, received_at AS receivedAt, payload_json AS payloadJson, 0 AS eventFault
      FROM state_history
      WHERE source = ? AND node_id IN ('B', 'C') AND received_at BETWEEN ? AND ?
        AND metadata_known = 1 AND retained = 0
      UNION ALL
      SELECT node_id, received_at, payload_json, 1
      FROM device_events
      WHERE source = ? AND node_id IN ('B', 'C') AND received_at BETWEEN ? AND ?
        AND metadata_known = 1 AND retained = 0
        AND (upper(event_code) IN ('FAULT', 'FAULT_RAISED', 'FAULT_DETECTED')
             OR upper(trim(json_extract(payload_json, '$.data.faultCode'))) NOT IN ('', 'NONE'))
      ORDER BY receivedAt
    `).iterate(...range, ...range);
  }

  /** 按源和节点利用历史索引取最近记录，再合并限定条数。 */
  listConsoleRecords({source, from, through, limit, includeTelemetry = false}) {
    const identity = sourceOption({source});
    const after = from === undefined ? '' : utcTimestamp(from);
    const before = utcTimestamp(through);
    const allNodes = Object.keys(NODE_ROLES);
    const kinds = [
      {kind: 'event', table: 'device_events', nodes: allNodes, code: 'event_code'},
      {kind: 'state', table: 'state_history', nodes: ['B', 'C'], code: 'NULL'}
    ];
    if (includeTelemetry) {
      kinds.push({kind: 'telemetry', table: 'telemetry_samples', nodes: allNodes, code: 'NULL', data: `
        COALESCE(json_extract(payload_json, '$.data'), json_object('lux', lux, 'feedbackLux', feedback_lux,
          'soilRaw', soil_raw, 'soilMoisturePct', soil_pct, 'temperatureC', temperature_c,
          'humidityPct', humidity_pct, 'pitchDeg', pitch_deg, 'rollDeg', roll_deg))
      `});
    }

    const records = [];
    for (const {kind, table, nodes, code, data = "json_extract(payload_json, '$.data')"} of kinds) {
      const latest = this.database.prepare(`
        SELECT id, source, node_id AS nodeId, boot_id AS bootId, seq, received_at AS receivedAt,
          ${code} AS eventCode, ${data} AS dataJson, quality_json AS qualityJson, retained
        FROM ${table}
        WHERE source = ? AND node_id = ? AND received_at BETWEEN ? AND ?
        ORDER BY received_at DESC, id DESC LIMIT ?
      `);
      for (const node of nodes) {
        for (const row of latest.all(identity, node, after, before, limit)) records.push({...row, kind});
      }
    }
    return records.sort((left, right) => right.receivedAt.localeCompare(left.receivedAt) ||
      left.kind.localeCompare(right.kind) || right.id - left.id).slice(0, limit)
      .map(({id, kind, dataJson, qualityJson, retained, ...record}) => ({
        ...record, id: `${kind}:${id}`, kind, data: JSON.parse(dataJson), quality: JSON.parse(qualityJson), retained: retainedValue(retained)
      }));
  }

  close() { this.database.close(); }
}
