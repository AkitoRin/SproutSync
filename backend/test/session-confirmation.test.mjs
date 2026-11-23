/** 本机人工确认流程回归；测试输入为 SIM，不连接真实 Broker，不证明硬件在线。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {SqliteStorage} from '../src/storage/sqlite.mjs';
import {runSessionCommand} from '../src/session-command.mjs';

const at = seconds => new Date(Date.parse('2026-11-18T00:00:00Z') + seconds * 1000).toISOString();
const msg = (bootId, seq, overrides = {}) => ({
  schemaVersion: 1, kind: 'telemetry', senderId: 'B', source: 'SIM', bootId, seq,
  uptimeMs: seq * 1000, quality: {feedbackLux: 'ok'}, data: {feedbackLux: 123}, ...overrides
});
const topic = message => `sproutsync/v1/${message.kind}/${message.senderId}`;
const packet = {retain: false, qos: 0, dup: false};
function setup(t) {
  const storage = new SqliteStorage(':memory:');
  t.after(() => storage.close());
  for (const [bootId, seq, second] of [['old', 50, 0], ['new', 100, 1]]) {
    const value = msg(bootId, seq);
    storage.saveValidMessage(topic(value), value, at(second), packet);
  }
  return storage;
}
const options = (overrides = {}) => ({
  source: 'SIM', expectedActiveBootId: 'old', expectedSeq: 100,
  confirmedAt: at(2), actor: 'test-operator', evidence: 'serial matched boot=new after physical reset', ...overrides
});

test('confirmation uses original receipt time, audits choice and retires other candidates without touching REAL', t => {
  const storage = setup(t);
  const other = msg('other-candidate', 0);
  storage.saveValidMessage(topic(other), other, at(1));
  const real = msg('real-unchanged', 1, {source: 'REAL'});
  storage.saveValidMessage(topic(real), real, at(1));
  const result = storage.confirmObservedSession('B', 'new', options());
  assert.equal(result.confirmed, true);
  assert.equal(result.safetyConfirmed, false);
  assert.equal(result.timeTrusted, false);
  assert.deepEqual(result.retiredBoots.map(row => row.bootId).sort(), ['old', 'other-candidate']);
  const device = storage.listDevices({source: 'SIM', now: at(2)})[0];
  assert.equal(device.lastBootId, 'new');
  assert.equal(device.lastSeq, 100);
  assert.equal(device.lastSeenAt, at(1));
  assert.equal(device.sessionConflict, false);
  assert.equal(device.safetyConfirmed, false);
  assert.equal(storage.listDevices({now: at(2)})[0].lastBootId, 'real-unchanged');
  const audit = storage.database.prepare('SELECT * FROM session_confirmations').get();
  assert.equal(audit.observed_received_at, at(1));
  assert.equal(audit.confirmed_at, at(2));
  assert.equal(audit.previous_boot_id, 'old');
  assert.equal(audit.selected_boot_id, 'new');
  assert.equal(JSON.parse(audit.retired_boots_json).length, 2);
  const old = msg('old', 500);
  assert.equal(storage.saveValidMessage(topic(old), old, at(3)).outcome, 'retired_session');
});

test('confirmation rejects stale/future receipts, active CAS mismatch, changed candidate and missing evidence', t => {
  const storage = setup(t);
  for (const [patch, outcome] of [
    [{confirmedAt: at(32)}, 'candidate_not_recent'],
    [{confirmedAt: at(0)}, 'candidate_not_recent'],
    [{expectedActiveBootId: 'already-changed'}, 'active_session_changed'],
    [{expectedSeq: 99}, 'candidate_changed']
  ]) {
    assert.equal(storage.confirmObservedSession('B', 'new', options(patch)).outcome, outcome);
  }
  for (const patch of [{evidence: ''}, {actor: ''}, {expectedSeq: -1}, {expectedActiveBootId: undefined}]) {
    assert.throws(() => storage.confirmObservedSession('B', 'new', options(patch)));
  }
  assert.equal(storage.confirmObservedSession('B', 'nonexistent', options()).outcome, 'not_candidate');
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM session_confirmations').get().n, 0);
  assert.equal(storage.listDevices({source: 'SIM', now: at(2)})[0].lastBootId, 'old');
});

test('late low seq and duplicate cannot refresh the highest candidate receipt for confirmation', t => {
  const storage = setup(t);
  const old = msg('new', 99);
  storage.saveValidMessage(topic(old), old, at(29));
  const duplicate = msg('new', 100);
  storage.saveValidMessage(topic(duplicate), duplicate, at(30), {...packet, dup: true});
  assert.equal(storage.confirmObservedSession('B', 'new', options({confirmedAt: at(40)})).outcome, 'candidate_not_recent');
});

test('retained-only sessions and sessions with any identity collision cannot be confirmed', t => {
  const storage = setup(t);
  const retained = msg('retained-only', 7);
  storage.saveValidMessage(topic(retained), retained, at(1), {...packet, retain: true});
  assert.equal(storage.confirmObservedSession('B', retained.bootId, options({expectedSeq: 7})).outcome, 'not_candidate');
  const collision = msg('new', 100, {data: {feedbackLux: 999}});
  assert.equal(storage.saveValidMessage(topic(collision), collision, at(2)).outcome, 'conflict');
  assert.equal(storage.confirmObservedSession('B', 'new', options()).outcome, 'identity_conflict');
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM session_confirmations').get().n, 0);
});

test('confirmation does not promote queued state at/below the confirmation point', t => {
  const storage = setup(t);
  const state = (seq, coverState) => msg('new', seq, {
    kind: 'state', senderId: 'B', data: {safetyMode: coverState}, quality: {}
  });
  storage.confirmObservedSession('B', 'new', options());
  const oldSnapshot = state(90, 'NORMAL');
  storage.saveValidMessage(topic(oldSnapshot), oldSnapshot, at(3));
  assert.equal(storage.getCurrentState('B', {source: 'SIM', now: at(3)}), null);
  const newSnapshot = state(101, 'MAINT');
  storage.saveValidMessage(topic(newSnapshot), newSnapshot, at(4));
  assert.equal(storage.getCurrentState('B', {source: 'SIM', now: at(4)}).seq, 101);
  const telemetry = msg('new', 110);
  storage.saveValidMessage(topic(telemetry), telemetry, at(5));
  const nextSnapshot = state(102, 'MAINT');
  storage.saveValidMessage(topic(nextSnapshot), nextSnapshot, at(6));
  assert.equal(storage.getCurrentState('B', {source: 'SIM', now: at(6)}).seq, 102);
});

test('audit write failure rolls back session choice, retired candidates and device summary', t => {
  const storage = setup(t);
  storage.database.exec(`CREATE TRIGGER reject_audit BEFORE INSERT ON session_confirmations
    BEGIN SELECT RAISE(ABORT, 'simulated audit failure'); END;`);
  assert.throws(() => storage.confirmObservedSession('B', 'new', options()), /audit failure/);
  assert.equal(storage.listObservedSessions('B', {source: 'SIM'}).find(row => row.status === 'active').bootId, 'old');
  assert.equal(storage.listDevices({source: 'SIM', now: at(2)})[0].lastSeq, 50);
});

test('CLI lists only the selected source and requires explicit confirmation flags', t => {
  const storage = setup(t);
  const listed = runSessionCommand(['list', '--node', 'B', '--source', 'SIM'], storage, at(2));
  assert.equal(listed.sessions.length, 2);
  assert.equal(listed.sessions[1].latestLiveReceivedAt, at(1));
  assert.throws(() => runSessionCommand(['confirm', '--node', 'B'], storage, at(2)));
  assert.throws(() => runSessionCommand(['confirm', '--node', 'B', '--latest'], storage, at(2)));
  const result = runSessionCommand(['confirm', '--node', 'B', '--source', 'SIM',
    '--boot', 'new', '--expected-active', 'old', '--expected-seq', '100',
    '--evidence', 'serial physically matched new boot'], storage, at(2));
  assert.equal(result.confirmed, true);
  assert.equal(storage.listObservedSessions('B', {source: 'SIM'}).find(row => row.status === 'active').bootId, 'new');
});
