const commandFields = `
  request_id AS requestId, user_id AS userId, chamber_id AS chamberId, action, origin, status,
  command_json AS commandJson, reason_code AS reasonCode, actual_duration_ms AS actualDurationMs,
  safety_mode_after AS safetyModeAfter, ack_boot_id AS ackBootId, ack_seq AS ackSeq,
  ack_json AS ackJson, issued_at AS issuedAt, acked_at AS ackedAt, updated_at AS updatedAt
`;

function commandRecord(row) {
  if (!row) return null;
  const {commandJson, ackJson, ...record} = row;
  return {...record, command: JSON.parse(commandJson), ack: ackJson === null ? null : JSON.parse(ackJson)};
}

export class DeviceCommandStorage {
  constructor(database) {
    this.database = database;
  }

  insert(envelope, {userId = null, chamberId, origin}) {
    const issuedAt = new Date(envelope.issuedAtMs).toISOString();
    const row = this.database.prepare(`
      INSERT INTO device_commands (
        request_id, user_id, chamber_id, action, origin, command_json, status, issued_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      RETURNING ${commandFields}
    `).get(envelope.requestId, userId, chamberId, envelope.data.action, origin, JSON.stringify(envelope), issuedAt, issuedAt);
    return commandRecord(row);
  }

  get(chamberId, requestId) {
    return commandRecord(this.database.prepare(`
      SELECT ${commandFields} FROM device_commands WHERE chamber_id = ? AND request_id = ?
    `).get(chamberId, requestId));
  }

  list(chamberId, limit) {
    return this.database.prepare(`
      SELECT ${commandFields} FROM device_commands WHERE chamber_id = ?
      ORDER BY issued_at DESC, rowid DESC LIMIT ?
    `).all(chamberId, limit).map(commandRecord);
  }

  failPending(requestId, reasonCode, updatedAt) {
    this.database.prepare(`
      UPDATE device_commands SET status = 'failed', reason_code = ?, updated_at = ?
      WHERE request_id = ? AND status = 'pending'
    `).run(reasonCode, updatedAt, requestId);
  }

  /** 在保存非 retained 回执的事务内更新，忽略 SIM、错配、乱序与终态后的回执。 */
  applyAck(message, payloadJson, receivedAt) {
    if (message.source !== 'REAL') return null;
    const {action, status, reasonCode = null, actualDurationMs = null, safetyModeAfter = null} = message.data;
    const row = this.database.prepare(`
      UPDATE device_commands SET status = ?, reason_code = ?, actual_duration_ms = ?, safety_mode_after = ?,
        ack_boot_id = ?, ack_seq = ?, ack_json = ?, acked_at = ?, updated_at = ?
      WHERE request_id = ? AND action = ? AND status IN ('pending', 'accepted', 'running')
        AND (ack_boot_id IS NULL OR ack_boot_id != ? OR ack_seq < ?)
        AND (status != 'running' OR ? != 'accepted')
      RETURNING ${commandFields}
    `).get(status, reasonCode, actualDurationMs, safetyModeAfter, message.bootId, message.seq, payloadJson,
      receivedAt, receivedAt, message.requestId, action, message.bootId, message.seq, status);
    return commandRecord(row);
  }
}
