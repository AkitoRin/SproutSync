import {SOIL_MIN, SOIL_MAX} from '../v1/care-rules.mjs';

// Live displays may show a disputed packet for diagnostics. It must not be cited as a fact by the advisor.
export function currentObservationFilter(db,source) {
  const check = db.prepare(`SELECT 1 FROM message_receipts r
    JOIN boot_sessions b USING(source,node_id,boot_id)
    WHERE r.source=? AND r.node_id=? AND r.boot_id=? AND r.seq=? AND b.status='active'
      AND r.metadata_known=1 AND r.retained=0
      AND NOT EXISTS (SELECT 1 FROM message_conflicts x WHERE x.source=r.source AND x.node_id=r.node_id
        AND x.boot_id=r.boot_id AND x.seq=r.seq)
      AND NOT EXISTS (SELECT 1 FROM session_confirmations sc WHERE sc.source=r.source AND sc.node_id=r.node_id
        AND sc.selected_boot_id=r.boot_id AND (r.seq<=sc.observed_seq OR r.received_at<sc.confirmed_at))`);
  return (node,row) => Boolean(row && check.get(source,node,row.bootId,row.seq));
}

// A rejected candidate can also be retired. Only a previous active boot has a previous_boot_id audit.
// Keep the active interval of historical boots and reject pre-confirmation or ambiguous observations.
const trusted = `
  JOIN boot_sessions b ON b.source=t.source AND b.node_id=t.node_id AND b.boot_id=t.boot_id
  LEFT JOIN session_confirmations sc ON sc.source=t.source AND sc.node_id=t.node_id AND sc.selected_boot_id=t.boot_id
  WHERE t.source=? AND t.node_id=? AND t.received_at BETWEEN ? AND ?
    AND t.metadata_known=1 AND t.retained=0
    AND (b.status='active' OR (b.status='retired' AND t.received_at<b.retired_at AND EXISTS (
      SELECT 1 FROM session_confirmations x WHERE x.source=b.source AND x.node_id=b.node_id AND x.previous_boot_id=b.boot_id)))
    AND (sc.id IS NULL OR (t.seq>sc.observed_seq AND t.received_at>=sc.confirmed_at))
    AND NOT EXISTS (SELECT 1 FROM message_conflicts x
      WHERE x.source=t.source AND x.node_id=t.node_id AND x.boot_id=t.boot_id AND x.seq=t.seq)`;

export function careRows(db, {source, userId, chamberId}, from, through) {
  const params = node => [source, node, from, through];
  const readings = db.prepare(`
    WITH samples AS (
      SELECT date(t.received_at,'+8 hours') AS day,
        CASE WHEN t.lux>=0 AND json_extract(quality_json,'$.lux')='ok' THEN t.lux END AS lux,
        CASE WHEN soil_pct BETWEEN 0 AND 100 AND json_extract(quality_json,'$.soil')='ok' THEN soil_pct END AS soil,
        CASE WHEN soil_raw IS NOT NULL AND json_extract(quality_json,'$.soil')='calibrating' THEN 1 END AS calibrating
      FROM telemetry_samples t ${trusted}
    )
    SELECT day,count(lux) AS aCount,sum(lux) AS aSum,count(soil) AS soilCount,sum(soil) AS soilSum,
      count(CASE WHEN soil BETWEEN ? AND ? THEN 1 END) AS comfortable,
      count(CASE WHEN soil<? THEN 1 END) AS dry,count(calibrating) AS calibrating
    FROM samples GROUP BY day`).all(...params('A'), SOIL_MIN, SOIL_MAX, SOIL_MIN);
  const reference = db.prepare(`
    SELECT date(t.received_at,'+8 hours') AS day,count(*) AS bCount,sum(feedback_lux) AS bSum
    FROM telemetry_samples t ${trusted}
      AND feedback_lux>=0 AND json_extract(quality_json,'$.feedbackLux')='ok'
    GROUP BY day`).all(...params('B'));
  const state = db.prepare(`
    SELECT t.id,t.boot_id AS boot,t.seq,t.received_at AS at,t.payload_json AS payload FROM state_history t
    ${trusted} ORDER BY t.received_at,t.id`);
  const event = db.prepare(`
    SELECT t.id,t.boot_id AS boot,t.seq,t.received_at AS at,t.event_code AS code,t.payload_json AS payload
    FROM device_events t ${trusted} ORDER BY t.received_at,t.id`);
  const commands = db.prepare(`
    SELECT d.rowid AS id,d.action,d.status,d.origin,d.issued_at AS at,d.acked_at AS ackedAt,
      d.actual_duration_ms AS durationMs,d.reason_code AS reason,
      json_extract(d.command_json,'$.data.lightOn') AS lightOn,
      (r.seq IS NOT NULL AND r.received_at BETWEEN d.issued_at AND ? AND r.metadata_known=1 AND r.retained=0
        AND json_extract(r.canonical_payload,'$.requestId')=d.request_id
        AND json_extract(r.canonical_payload,'$.data.action')=d.action
        AND json_extract(r.canonical_payload,'$.data.status')=d.status
        AND NOT EXISTS (SELECT 1 FROM message_conflicts x WHERE x.source=r.source AND x.node_id='B'
          AND x.boot_id=r.boot_id AND x.seq=r.seq)) AS confirmed
    FROM device_commands d LEFT JOIN message_receipts r ON r.source='REAL' AND r.node_id='B'
      AND r.kind='ack' AND r.boot_id=d.ack_boot_id AND r.seq=d.ack_seq
    WHERE d.user_id=? AND d.chamber_id=? AND d.issued_at BETWEEN ? AND ?
      AND d.origin IN ('MP','WEB') AND d.action IN ('WATER_ONCE','SET_LIGHT','STOP_ALL')
    ORDER BY d.issued_at,d.rowid`);
  return {
    readings, reference,
    states: node => state.iterate(...params(node)),
    events: node => event.iterate(...params(node)),
    commands: source === 'REAL' ? commands.iterate(through, userId, chamberId, from, through) : []
  };
}
