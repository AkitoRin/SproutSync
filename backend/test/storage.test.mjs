import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {SqliteStorage} from '../src/storage/sqlite.mjs';

const START = '2026-11-17T00:00:00.000Z';
const at = seconds => new Date(Date.parse(START) + seconds * 1000).toISOString();
const topic = message => `sproutsync/v1/${message.kind}/${message.senderId}`;
const telemetry = (overrides = {}) => ({
  schemaVersion: 1, kind: 'telemetry', senderId: 'B', bootId: 'boot-b-first',
  seq: 1, uptimeMs: 1000, source: 'REAL', quality: {lux: 'ok'},
  data: {feedbackLux: 203.33}, ...overrides
});
const state = (overrides = {}) => ({
  ...telemetry(), kind: 'state', data: {safetyMode: 'MAINT', pumpMode: 'IDLE', lightOn: false},
  ...overrides
});
const event = (overrides = {}) => ({
  ...telemetry(), kind: 'event', data: {eventCode: 'OBSERVATION_ONLY'}, ...overrides
});

function storageFor(t, databasePath = ':memory:') {
  const storage = new SqliteStorage(databasePath);
  t.after(() => storage.close());
  return storage;
}

/** 测试操作者已在现场核对的显式参数；生产入口不会自动猜这些值。 */
function confirm(storage, bootId, confirmedAt = at(2)) {
  const sessions = storage.listObservedSessions('B');
  return storage.confirmObservedSession('B', bootId, {
    confirmedAt, expectedActiveBootId: sessions.find(row => row.status === 'active')?.bootId ?? null,
    expectedSeq: sessions.find(row => row.bootId === bootId).highestSeq,
    actor: 'test-operator', evidence: 'unit test: observed serial boot matches candidate'
  });
}

/** 这些测试只验证服务器存储行为，不发布 MQTT，也不代表真实板间通信。 */
test('receipt identity spans kinds and rejects conflicting payload without changing observations', t => {
  const storage = storageFor(t);
  const message = telemetry();
  assert.equal(storage.saveValidMessage(topic(message), message, START).outcome, 'accepted');
  const conflict = storage.saveValidMessage(topic(state()), state(), at(5));
  assert.equal(conflict.outcome, 'conflict');
  assert.equal(conflict.freshnessAdvanced, false);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM message_receipts').get().n, 1);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM state_history').get().n, 0);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM message_conflicts').get().n, 1);
  assert.equal(storage.listDevices({now: at(6)})[0].lastSeenAt, START);
  const changedValue = telemetry({data: {feedbackLux: 1}});
  assert.equal(storage.saveValidMessage(topic(changedValue), changedValue, at(7)).outcome, 'conflict');
  assert.equal(storage.listTelemetry('B')[0].feedbackLux, 203.33);
});

test('duplicate delivery and JSON key ordering do not refresh freshness', t => {
  const storage = storageFor(t);
  const message = state();
  storage.saveValidMessage(topic(message), message, START);
  const reordered = Object.fromEntries(Object.entries(message).reverse());
  reordered.data = Object.fromEntries(Object.entries(message.data).reverse());
  assert.equal(storage.saveValidMessage(topic(message), reordered, at(29), {dup: true, qos: 1}).outcome, 'duplicate');
  const current = storage.getCurrentState('B', {now: at(31)});
  assert.equal(current.receivedAt, START);
  assert.equal(current.stale, true);
  assert.equal(current.timeTrusted, false);
  assert.equal(current.trustedForControl, false);
  assert.equal(storage.listDevices({now: at(31)})[0].onlineStatus, 'stale');
});

test('out of order state, telemetry and event remain history without regressing global seq', t => {
  const storage = storageFor(t);
  const current = state({seq: 10});
  storage.saveValidMessage(topic(current), current, START);
  for (const message of [state({seq: 3}), telemetry({seq: 4}), event({seq: 7})]) {
    const result = storage.saveValidMessage(topic(message), message, at(10));
    assert.equal(result.outcome, 'out_of_order');
    assert.equal(result.stored, true);
    assert.equal(result.freshnessAdvanced, false);
  }
  assert.equal(storage.getCurrentState('B', {now: at(11)}).seq, 10);
  assert.equal(storage.listDevices({now: at(11)})[0].lastSeq, 10);
  assert.equal(storage.listDevices({now: at(11)})[0].lastSeenAt, START);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM state_history').get().n, 2);
  assert.equal(storage.listTelemetry('B').length, 1);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM device_events').get().n, 1);
});

test('state projection has its own seq without regressing the cross-kind device high-water mark', t => {
  const storage = storageFor(t);
  storage.saveValidMessage(topic(state()), state({seq: 10}), START);
  storage.saveValidMessage(topic(telemetry()), telemetry({seq: 20}), at(1));
  const result = storage.saveValidMessage(topic(state()), state({seq: 15}), at(2));
  assert.equal(result.outcome, 'out_of_order');
  assert.equal(result.currentStateAdvanced, true);
  assert.equal(result.freshnessAdvanced, false);
  assert.equal(storage.getCurrentState('B', {now: at(3)}).seq, 15);
  assert.equal(storage.getCurrentState('B', {now: at(3)}).safetyConfirmed, false);
  assert.equal(storage.listDevices({now: at(3)})[0].lastSeq, 20);
  assert.equal(storage.listDevices({now: at(3)})[0].lastSeenAt, at(1));
});

test('retained deliveries are history only across all supported kinds', t => {
  const storage = storageFor(t);
  for (const message of [state({seq: 1}), telemetry({seq: 2}), event({seq: 3})]) {
    const result = storage.saveValidMessage(topic(message), message, START, {retain: true, qos: 1});
    assert.equal(result.outcome, 'retained');
    assert.equal(result.freshnessAdvanced, false);
  }
  assert.deepEqual(storage.listDevices(), []);
  assert.equal(storage.getCurrentState('B'), null);
  assert.equal(storage.listTelemetry('B')[0].retained, true);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM boot_sessions').get().n, 0);
  assert.equal(storage.saveValidMessage(topic(state()), state(), at(1)).outcome, 'duplicate');
  assert.deepEqual(storage.listDevices(), []);
});

test('retained higher seq cannot advance an existing current state or the device clock', t => {
  const storage = storageFor(t);
  storage.saveValidMessage(topic(state()), state(), START);
  storage.saveValidMessage(topic(state()), state({seq: 900}), at(29), {retain: true});
  assert.equal(storage.getCurrentState('B', {now: at(31)}).seq, 1);
  assert.equal(storage.getCurrentState('B', {now: at(31)}).stale, true);
  assert.equal(storage.listDevices({now: at(31)})[0].lastSeenAt, START);
  assert.equal(storage.saveValidMessage(topic(state()), state({seq: 2}), at(32)).outcome, 'accepted');
});

test('unknown boot remains candidate and invalidates apparent freshness until explicit confirmation', t => {
  const storage = storageFor(t);
  storage.saveValidMessage(topic(state()), state({seq: 30}), START);
  const newer = telemetry({bootId: 'opaque-second', seq: 0});
  const candidate = storage.saveValidMessage(topic(newer), newer, at(1));
  assert.equal(candidate.outcome, 'candidate_session');
  assert.equal(candidate.freshnessAdvanced, false);
  const oldCurrent = storage.getCurrentState('B', {now: at(2)});
  assert.equal(oldCurrent.sessionCurrent, true);
  assert.equal(oldCurrent.sessionConflict, true);
  assert.equal(oldCurrent.stale, true);
  assert.equal(oldCurrent.timeTrusted, false);
  assert.equal(storage.listDevices({now: at(2)})[0].lastSeq, 30);
  assert.equal(storage.listDevices({now: at(2)})[0].lastSeenAt, START);
  assert.equal(confirm(storage, newer.bootId).outcome, 'confirmed');
  assert.equal(storage.getCurrentState('B', {now: at(2)}).sessionCurrent, false);
  const confirmedSample = telemetry({...newer, seq: 1});
  storage.saveValidMessage(topic(confirmedSample), confirmedSample, at(2));
  const delayedOld = state({seq: 99});
  assert.equal(storage.saveValidMessage(topic(delayedOld), delayedOld, at(3)).outcome, 'retired_session');
  const summary = storage.listDevices({now: at(4)})[0];
  assert.equal(summary.lastBootId, 'opaque-second');
  assert.equal(summary.lastSeq, 1);
  assert.equal(summary.lastSeenAt, at(2));
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM state_history').get().n, 2);
});

test('REAL and SIM identities, current state and queries are isolated', t => {
  const storage = storageFor(t);
  for (const source of ['REAL', 'SIM']) {
    const message = telemetry({source});
    assert.equal(storage.saveValidMessage(topic(message), message, START).outcome, 'accepted');
    const snapshot = state({source, seq: 2, data: {safetyMode: source === 'REAL' ? 'MAINT' : 'NORMAL'}});
    storage.saveValidMessage(topic(snapshot), snapshot, at(1));
  }
  assert.equal(storage.listTelemetry('B').length, 1);
  assert.equal(storage.listTelemetry('B')[0].source, 'REAL');
  assert.equal(storage.listTelemetry('B', {source: 'SIM'})[0].source, 'SIM');
  assert.equal(storage.listTelemetry('B', 1, {source: 'SIM'})[0].source, 'SIM');
  assert.equal(storage.listDevices({now: at(2)})[0].source, 'REAL');
  assert.equal(storage.listDevices({source: 'SIM', now: at(2)})[0].source, 'SIM');
  assert.equal(JSON.parse(storage.getCurrentState('B', {now: at(2)}).payloadJson).data.safetyMode, 'MAINT');
  assert.equal(JSON.parse(storage.getCurrentState('B', {source: 'SIM', now: at(2)}).payloadJson).data.safetyMode, 'NORMAL');
});

test('current observation window is configurable and never claims device generation time', t => {
  const storage = storageFor(t);
  storage.saveValidMessage(topic(state()), state(), START);
  const fresh = storage.getCurrentState('B', {now: at(2), maxAgeMs: 5000});
  assert.equal(fresh.stale, false);
  assert.equal(fresh.observedFresh, true);
  assert.equal(fresh.retained, false);
  assert.equal(fresh.uptimeMs, 1000);
  assert.equal(fresh.freshnessBasis, 'server_received_at');
  assert.equal(fresh.generatedAtVerified, false);
  assert.equal(fresh.timeTrusted, false);
  assert.equal(storage.getCurrentState('B', {now: at(2), maxAgeMs: 1000}).stale, true);
  assert.equal(storage.getCurrentState('B', {now: at(-1)}).stale, true);
  assert.throws(() => storage.getCurrentState('B', {maxAgeMs: -1}), /maxAgeMs/);
});

test('confirmation resolves multiple candidates and failures roll back the chosen session', t => {
  const storage = storageFor(t);
  storage.saveValidMessage(topic(state()), state(), START);
  for (const bootId of ['candidate-one', 'candidate-two']) {
    const pending = state({bootId, seq: 5});
    assert.equal(storage.saveValidMessage(topic(pending), pending, at(1)).outcome, 'candidate_session');
  }
  storage.database.exec(`CREATE TRIGGER reject_session BEFORE UPDATE OF status ON boot_sessions
    WHEN NEW.boot_id = 'candidate-one' AND NEW.status = 'active'
    BEGIN SELECT RAISE(ABORT, 'confirmation failure'); END;`);
  assert.throws(() => confirm(storage, 'candidate-one'), /confirmation failure/);
  const original = storage.database.prepare("SELECT boot_id AS bootId FROM boot_sessions WHERE status = 'active'").get();
  assert.equal(original.bootId, 'boot-b-first');
  storage.database.exec('DROP TRIGGER reject_session');
  confirm(storage, 'candidate-one');
  const update = state({bootId: 'candidate-one', seq: 6});
  storage.saveValidMessage(topic(update), update, at(2));
  const current = storage.getCurrentState('B', {now: at(3)});
  assert.equal(current.bootId, 'candidate-one');
  assert.equal(current.sessionConflict, false);
  assert.equal(current.observedFresh, true);
  assert.equal(current.safetyConfirmed, false);
});

test('null, quality, uptime and packet flags survive history persistence', t => {
  const storage = storageFor(t);
  const message = telemetry({data: {feedbackLux: null}, quality: {lux: 'invalid'}, uptimeMs: 9876});
  storage.saveValidMessage(topic(message), message, START, {qos: 1, dup: true});
  const row = storage.listTelemetry('B')[0];
  assert.equal(row.feedbackLux, null);
  assert.equal(row.uptimeMs, 9876);
  assert.deepEqual(JSON.parse(row.qualityJson), {lux: 'invalid'});
  assert.deepEqual(row.quality, {lux: 'invalid'});
  assert.equal(row.retain, false);
  assert.deepEqual(row.metadata, {retain: false, qos: 1, dup: true, known: true});
  assert.equal(row.receivedAt, START);
  assert.equal(row.source, 'REAL');
  const receipt = storage.database.prepare('SELECT qos, duplicate_flag AS dup FROM message_receipts').get();
  assert.equal(receipt.qos, 1);
  assert.equal(receipt.dup, 1);
});

test('failure while promoting current state rolls back receipts, history, sessions and summaries', t => {
  const storage = storageFor(t);
  storage.saveValidMessage(topic(state()), state(), START);
  storage.database.exec(`
    CREATE TRIGGER reject_state BEFORE INSERT ON device_current_state
    WHEN NEW.seq = 2 BEGIN SELECT RAISE(ABORT, 'test promotion failure'); END;
  `);
  assert.throws(() => storage.saveValidMessage(topic(state()), state({seq: 2}), at(1)), /test promotion failure/);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM message_receipts').get().n, 1);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM state_history').get().n, 1);
  assert.equal(storage.database.prepare('SELECT highest_seq AS seq FROM boot_sessions').get().seq, 1);
  assert.equal(storage.listDevices({now: at(2)})[0].lastSeq, 1);
  assert.equal(storage.getCurrentState('B', {now: at(2)}).seq, 1);
  storage.database.exec('DROP TRIGGER reject_state');
  assert.equal(storage.saveValidMessage(topic(state()), state({seq: 2}), at(3)).outcome, 'accepted');
});

test('disk reopen preserves receipts, source isolation and retired session decisions', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sproutsync-storage-'));
  let storage;
  try {
    const databasePath = join(directory, 'observations.sqlite');
    storage = new SqliteStorage(databasePath);
    storage.saveValidMessage(topic(state()), state(), START);
    const candidate = state({bootId: 'new-session', seq: 0});
    storage.saveValidMessage(topic(candidate), candidate, at(1));
    confirm(storage, candidate.bootId, at(1));
    const newState = state({...candidate, seq: 1});
    storage.saveValidMessage(topic(newState), newState, at(1));
    storage.close();
    storage = new SqliteStorage(databasePath);
    const sessionAudit = storage.database.prepare('SELECT selected_boot_id AS bootId FROM session_confirmations').all();
    assert.equal(sessionAudit.length, 1);
    assert.equal(sessionAudit[0].bootId, 'new-session');
    assert.equal(storage.saveValidMessage(topic(newState), newState, at(2)).outcome, 'duplicate');
    assert.equal(storage.saveValidMessage(topic(state()), state({seq: 9}), at(3)).outcome, 'retired_session');
    assert.equal(storage.getCurrentState('B', {now: at(4)}).bootId, 'new-session');
    assert.equal(storage.listDevices({now: at(4)})[0].lastSeenAt, at(1));
    assert.deepEqual(storage.listDevices({source: 'SIM'}), []);
    assert.deepEqual(storage.database.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
      .map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8]);
  } finally {
    storage?.close();
    rmSync(directory, {recursive: true, force: true});
  }
});

test('v1 migration preserves history without inventing retain metadata or current freshness', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sproutsync-v1-migration-'));
  const databasePath = join(directory, 'legacy.sqlite');
  let storage;
  let legacy;
  try {
    legacy = new DatabaseSync(databasePath);
    legacy.exec(readFileSync(new URL('../database/migrations/001_initial.sql', import.meta.url), 'utf8'));
    legacy.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    legacy.prepare('INSERT INTO schema_migrations VALUES (1, ?)').run(START);
    const message = state({source: 'SIM'});
    legacy.prepare(`INSERT INTO devices (node_id, last_boot_id, last_seen_at, last_seq, updated_at)
      VALUES ('B', ?, ?, 1, ?)`).run(message.bootId, START, START);
    legacy.prepare(`INSERT INTO device_current_state (node_id, boot_id, seq, source, payload_json, received_at)
      VALUES ('B', ?, 1, 'SIM', ?, ?)`).run(message.bootId, JSON.stringify(message), START);
    legacy.close();
    legacy = null;
    storage = new SqliteStorage(databasePath);
    assert.deepEqual(storage.listDevices(), []);
    const current = storage.getCurrentState('B', {source: 'SIM', now: at(1)});
    assert.equal(current.retained, null);
    assert.equal(current.stale, true);
    assert.equal(current.metadataKnown, 0);
    const result = storage.saveValidMessage(topic(message), message, at(2));
    assert.equal(result.outcome, 'legacy_identity_unverifiable');
    assert.equal(result.freshnessAdvanced, false);
    assert.equal(storage.listDevices({source: 'SIM'})[0].lastSeenAt, null);
  } finally {
    legacy?.close();
    storage?.close();
    rmSync(directory, {recursive: true, force: true});
  }
});

test('forward migration upgrades a disk database already using receipt migration 002', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sproutsync-v2-migration-'));
  const databasePath = join(directory, 'receipts-v2.sqlite');
  let storage;
  let legacy;
  try {
    legacy = new DatabaseSync(databasePath);
    legacy.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    for (const [version, filename] of [[1, '001_initial.sql'], [2, '002_receipts_and_observed_sessions.sql']]) {
      legacy.exec(readFileSync(new URL('../database/migrations/' + filename, import.meta.url), 'utf8'));
      legacy.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(version, START);
    }
    legacy.prepare(`INSERT INTO boot_sessions (
      source, node_id, boot_id, status, first_observed_at, last_observed_at, highest_seq
    ) VALUES ('REAL', 'B', 'known-v2-session', 'active', ?, ?, 100)`).run(START, START);
    legacy.close();
    legacy = null;
    storage = new SqliteStorage(databasePath);
    const pending = telemetry({bootId: 'unknown-v3-session'});
    assert.equal(storage.saveValidMessage(topic(pending), pending, at(1)).outcome, 'candidate_session');
    assert.equal(storage.database.prepare("SELECT boot_id AS bootId FROM boot_sessions WHERE status = 'active'").get().bootId,
      'known-v2-session');
    assert.deepEqual(storage.database.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
      .map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(storage.listTelemetry('B')[0].bootId, 'unknown-v3-session');
  } finally {
    legacy?.close();
    storage?.close();
    rmSync(directory, {recursive: true, force: true});
  }
});

test('004 to 005 disk upgrade preserves observed sessions and seeds two unbound chambers exactly once', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sproutsync-v4-migration-'));
  const databasePath = join(directory, 'observed-v4.sqlite');
  let legacy;
  let storage;
  try {
    legacy = new DatabaseSync(databasePath);
    legacy.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    const migrations = ['001_initial.sql', '002_receipts_and_observed_sessions.sql',
      '003_candidate_boot_sessions.sql', '004_session_confirmations.sql'];
    for (const [index, filename] of migrations.entries()) {
      legacy.exec(readFileSync(new URL(`../database/migrations/${filename}`, import.meta.url), 'utf8'));
      legacy.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(index + 1, START);
    }
    legacy.prepare(`INSERT INTO boot_sessions (
      source, node_id, boot_id, status, first_observed_at, last_observed_at, highest_seq
    ) VALUES ('REAL', 'B', 'old-active', 'active', ?, ?, 18)`).run(START, START);
    legacy.prepare(`INSERT INTO session_confirmations (
      source, node_id, previous_boot_id, selected_boot_id, observed_seq, observed_received_at, confirmed_at,
      actor, evidence, retired_boots_json
    ) VALUES ('REAL', 'B', 'previous-boot', 'old-active', 18, ?, ?, 'fixture', 'serial fixture', '[]')`).run(START, START);
    const legacyMessage = telemetry({bootId: 'old-active', seq: 18});
    legacy.prepare(`INSERT INTO telemetry_samples (
      source, node_id, boot_id, seq, feedback_lux, quality_json, payload_json, received_at, retained, metadata_known
    ) VALUES ('REAL', 'B', 'old-active', 18, ?, ?, ?, ?, 0, 1)`)
      .run(legacyMessage.data.feedbackLux, JSON.stringify(legacyMessage.quality), JSON.stringify(legacyMessage), START);
    legacy.close();
    legacy = null;

    storage = new SqliteStorage(databasePath);
    assert.deepEqual(storage.database.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
      .map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(storage.listTelemetry('B')[0].seq, 18);
    assert.equal(storage.database.prepare('SELECT status FROM boot_sessions WHERE boot_id = ?').get('old-active').status, 'active');
    assert.equal(storage.database.prepare('SELECT evidence FROM session_confirmations').get().evidence, 'serial fixture');
    const chambers = storage.database.prepare(`
      SELECT chamber_code, source, owner_user_id, claim_hash, binding_revision FROM chambers ORDER BY source
    `).all().map(row => [row.chamber_code, row.source, row.owner_user_id, row.claim_hash, row.binding_revision]);
    assert.deepEqual(chambers, [['SS-CHAMBER-B01', 'REAL', null, null, 1], ['SS-DEMO-B01', 'SIM', null, null, 1]]);
    assert.throws(() => storage.database.prepare('INSERT INTO plants (user_id, plant_name, species, updated_at) VALUES (?, ?, ?, ?)')
      .run('missing-user', '苗', '绿萝', START), /FOREIGN KEY constraint failed/);
    storage.close();
    storage = null;

    storage = new SqliteStorage(databasePath);
    assert.equal(storage.database.prepare('SELECT count(*) AS n FROM chambers').get().n, 2);
    assert.equal(storage.database.prepare('SELECT count(*) AS n FROM session_confirmations').get().n, 1);
  } finally {
    legacy?.close();
    storage?.close();
    rmSync(directory, {recursive: true, force: true});
  }
});

for (const version of [6, 7]) {
  test(`00${version} disk upgrade to 008 preserves data and backfills plant start times`, () => {
    const directory = mkdtempSync(join(tmpdir(), 'sproutsync-v8-migration-'));
    const databasePath = join(directory, 'legacy.sqlite');
    let legacy;
    let storage;
    try {
      legacy = new DatabaseSync(databasePath);
      legacy.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
      const migrations = ['001_initial.sql', '002_receipts_and_observed_sessions.sql', '003_candidate_boot_sessions.sql',
        '004_session_confirmations.sql', '005_auth_chambers_care_profiles.sql', '006_qr_web_login.sql', '007_device_commands.sql'];
      for (const [index, filename] of migrations.slice(0, version).entries()) {
        legacy.exec(readFileSync(new URL(`../database/migrations/${filename}`, import.meta.url), 'utf8'));
        legacy.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(index + 1, START);
      }
      legacy.prepare(`
        INSERT INTO users (id, nickname, created_at, updated_at) VALUES ('bound-owner', '已绑定', ?, ?), ('unbound-owner', '未绑定', ?, ?)
      `).run(START, START, START, START);
      legacy.prepare("UPDATE chambers SET owner_user_id = 'bound-owner', bound_at = ? WHERE source = 'SIM'").run(at(1));
      legacy.prepare(`
        INSERT INTO plants (user_id, plant_name, species, days_together, updated_at)
        VALUES ('bound-owner', '青芽', '绿萝', 3, ?), ('unbound-owner', '花花', '薄荷', 2, ?)
      `).run(at(5), at(9));
      if (version === 7) {
        legacy.prepare(`
          INSERT INTO device_commands (request_id, user_id, action, origin, command_json, status, issued_at, updated_at)
          VALUES ('legacy-command', 'bound-owner', 'SET_LIGHT', 'WEB', '{}', 'completed', ?, ?)
        `).run(START, START);
      }
      legacy.close();
      legacy = null;

      storage = new SqliteStorage(databasePath);
      const {database} = storage;
      assert.deepEqual(database.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
        .map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8]);
      const plants = database.prepare('SELECT * FROM plants ORDER BY user_id').all().map(row => ({...row}));
      assert.deepEqual(plants, [
        {user_id: 'bound-owner', plant_name: '青芽', species: '绿萝', days_together: 3, updated_at: at(5), planted_at: at(1)},
        {user_id: 'unbound-owner', plant_name: '花花', species: '薄荷', days_together: 2, updated_at: at(9), planted_at: at(9)}
      ]);
      const user = database.prepare("SELECT nickname, avatar_mime, avatar_bytes, avatar_hash FROM users WHERE id = 'bound-owner'").get();
      assert.deepEqual({...user}, {nickname: '已绑定', avatar_mime: null, avatar_bytes: null, avatar_hash: null});
      assert.throws(() => database.prepare(`
        UPDATE users SET avatar_mime = 'image/png', avatar_bytes = ?, avatar_hash = ? WHERE id = 'bound-owner'
      `).run('text', 'a'.repeat(64)), /cannot store TEXT value in BLOB column/);
      assert.equal(database.prepare("SELECT bound_at FROM chambers WHERE owner_user_id = 'bound-owner'").get().bound_at, at(1));
      if (version === 7) {
        assert.equal(database.prepare("SELECT status FROM device_commands WHERE request_id = 'legacy-command'").get().status,
          'completed');
      }
    } finally {
      legacy?.close();
      storage?.close();
      rmSync(databasePath, {force: true});
      rmdirSync(directory);
    }
  });
}
