/** MQTT callbacks and REAL-labelled messages from a test double, with no live hardware. */
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {validateMessage} from '@sproutsync/contract/mqtt-v1/validate.mjs';
import {createApp} from '../src/app.mjs';
import {ACK_TOPIC, COMMAND_TOPIC, INBOUND_SUBSCRIPTIONS, loadConfig} from '../src/config.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';

const NOW = Date.parse('2026-12-15T08:00:00Z');
const CHAMBER = 'SS-CHAMBER-B01';
const DEFAULT_RULES = {luxLowThreshold: 2000, soilDryThresholdPct: 30, waterDurationSec: 5, waterCooldownSec: 60};
const RULES = {luxLowThreshold: 2250, soilDryThresholdPct: 35, waterDurationSec: 17, waterCooldownSec: 120};
const fixture = name => JSON.parse(readFileSync(new URL(`../../contract/mqtt-v1/fixtures/${name}.valid.json`, import.meta.url)));

async function setup(t) {
  const storage = new SqliteStorage(':memory:');
  const client = new EventEmitter();
  const sent = [];
  client.subscribe = (topics, callback) => {
    assert.deepEqual(topics, INBOUND_SUBSCRIPTIONS);
    callback(null, Object.entries(topics).map(([topic, {qos}]) => ({topic, qos})));
  };
  client.end = (force, options, callback) => callback();
  client.onPublish = (envelope, callback) => callback();
  client.publish = (topic, payload, options, callback) => {
    const envelope = JSON.parse(payload);
    sent.push({topic, envelope, options});
    client.onPublish(envelope, callback);
  };
  const app = await createApp({
    storage, clock: () => NOW, config: loadConfig({
      SPROUTSYNC_WECHAT_APPID: 'test-app', SPROUTSYNC_WECHAT_SECRET: 'test-secret'
    }),
    mqttClientFactory: () => client, logger: {log() {}, error() {}},
    fetchImpl: async () => new Response(JSON.stringify({openid: 'lab-owner'}), {status: 200})
  });
  t.after(() => app.close());
  client.emit('connect');

  async function http(method, path, {token, body, status = 200} = {}) {
    const response = await app.inject({method, url: `/api/v1${path}`,
      headers: token ? {authorization: `Bearer ${token}`} : {}, payload: body});
    assert.equal(response.statusCode, status, response.payload);
    return response.json();
  }

  async function bind(token, chamber = CHAMBER) {
    const response = await http('POST', '/chambers/bind', {token, body: {
      method: 'code', payload: chamber, ...(chamber === CHAMBER ? {claimCode: 'SPROUT-B01'} : {})
    }});
    return response.chamber;
  }

  async function owner() {
    const account = await http('POST', '/auth/wechat', {body: {code: 'test-code'}});
    const chamber = await bind(account.token);
    return {...account, chamber};
  }

  function receive(message, packet = {}) {
    client.emit('message', `sproutsync/v1/${message.kind}/${message.senderId}`,
      Buffer.from(JSON.stringify(message)), {qos: 1, ...packet});
  }

  let ackSeq = 100;
  function ack(envelope, status, {data, ...fields} = {}, packet) {
    const message = {...fixture('ack-B'), bootId: 'test-b-boot', requestId: envelope.requestId, seq: ++ackSeq,
      data: {action: envelope.data.action, status, ...data}, ...fields};
    receive(message, packet);
    return message;
  }

  return {app, storage, client, sent, http, bind, owner, receive, ack};
}

test('hardware routes require a current REAL binding and writes require MQTT', async t => {
  const {storage, client, sent, http, bind, owner} = await setup(t);
  for (const [method, path] of [['POST', '/commands/water'], ['GET', '/commands'], ['GET', '/commands/any'],
    ['GET', '/devices/sessions'], ['POST', '/devices/sessions/confirm-online']]) {
    assert.equal((await http(method, path, {token: 'invalid', status: 401})).code, 'AUTH_REQUIRED');
  }

  const regular = await http('POST', '/auth/register', {
    body: {login: 'test-hardware', password: 'local-test-password'}, status: 201
  });
  assert.equal((await http('POST', '/commands/stop', {token: regular.token, status: 403})).code, 'CHAMBER_NOT_BOUND');
  assert.equal((await http('GET', '/devices/sessions', {token: regular.token, status: 403})).code, 'CHAMBER_NOT_BOUND');
  const sim = await bind(regular.token, 'SS-DEMO-B01');
  assert.equal((await http('POST', '/commands/light', {
    token: regular.token, body: {lightOn: true}, status: 403
  })).code, 'SIM_CHAMBER_NO_HARDWARE');
  await http('PUT', '/care-profile', {token: regular.token, body: {values: RULES, expectedRevision: 1}});
  await http('POST', '/chambers/unbind', {token: regular.token, body: {bindingRevision: sim.bindingRevision}});

  const demo = await http('POST', '/auth/demo');
  await bind(demo.token, 'SS-DEMO-B01');
  assert.equal((await http('POST', '/devices/sessions/confirm-online', {
    token: demo.token, status: 403
  })).code, 'SIM_CHAMBER_NO_HARDWARE');

  const {token, chamber} = await owner();
  client.emit('offline');
  assert.equal((await http('POST', '/commands/water', {token, status: 503})).code, 'MQTT_NOT_CONNECTED');
  assert.deepEqual((await http('GET', '/commands', {token})).commands, []);
  assert.equal((await http('GET', '/commands/unknown', {token, status: 404})).code, 'COMMAND_NOT_FOUND');
  assert.deepEqual((await http('GET', '/devices/sessions', {token})).active, {A: null, B: null, C: null});
  await http('POST', '/chambers/unbind', {token, body: {bindingRevision: chamber.bindingRevision}});
  assert.equal((await http('GET', '/commands', {token, status: 403})).code, 'CHAMBER_NOT_BOUND');
  assert.equal(sent.length, 0);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM device_commands').get().n, 0);
});

test('water persists pending before publish, returns the first ACK and keeps the terminal ACK', async t => {
  const {storage, client, sent, http, owner, ack, receive} = await setup(t);
  const {token, user} = await owner();
  let pending;
  let brokerCallback;
  let accepted;
  client.onPublish = (envelope, callback) => {
    pending = storage.commands.get(CHAMBER, envelope.requestId);
    brokerCallback = callback;
    accepted = ack(envelope, 'accepted');
  };
  const first = await http('POST', '/commands/water', {token, body: {origin: 'MP'}});
  brokerCallback();
  const [{topic, envelope, options}] = sent;
  assert.equal(topic, COMMAND_TOPIC);
  assert.deepEqual(options, {qos: 1, retain: false});
  assert.equal(validateMessage(topic, envelope).ok, true);
  assert.equal(envelope.ttlMs, 8000);
  assert.deepEqual(envelope.data, {action: 'WATER_ONCE', durationMs: 5000, origin: 'MP'});
  assert.equal(pending.status, 'pending');
  assert.equal(pending.ack, null);
  assert.equal(first.userId, user.id);
  assert.equal(first.chamberId, CHAMBER);
  assert.equal(first.requestId, envelope.requestId);
  assert.equal(first.status, 'accepted');
  assert.deepEqual(first.ack, accepted);
  assert.equal((await http('GET', `/commands/${first.requestId}`, {token})).status, 'accepted');

  receive(accepted, {dup: true});
  receive({...accepted, data: {...accepted.data, status: 'completed'}});
  receive({...fixture('telemetry-B'), source: 'REAL', bootId: accepted.bootId, seq: accepted.seq});
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM message_conflicts').get().n, 2);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM message_receipts WHERE kind = ?').get('ack').n, 1);
  assert.equal(storage.listObservedSessions('B').length, 0);

  const completed = ack(envelope, 'completed', {data: {actualDurationMs: 1840, safetyModeAfter: 'NORMAL'}});
  ack(envelope, 'running');
  const last = await http('GET', `/commands/${first.requestId}`, {token});
  assert.equal(last.status, 'completed');
  assert.equal(last.actualDurationMs, 1840);
  assert.equal(last.safetyModeAfter, 'NORMAL');
  assert.equal(last.ackBootId, completed.bootId);
  assert.equal(last.ackSeq, completed.seq);
  assert.equal(last.ackedAt, new Date(NOW).toISOString());
  assert.equal(last.updatedAt, last.ackedAt);
  assert.deepEqual(last.ack, completed);
  assert.deepEqual((await http('GET', '/commands?limit=1', {token})).commands, [last]);
  await http('GET', '/commands?limit=0', {token, status: 400});
});

test('unsafe or malformed durations are rejected and light, stop and resume send the requested action', async t => {
  const {storage, client, sent, http, owner, ack} = await setup(t);
  const {token} = await owner();
  await http('PUT', '/care-profile', {token, body: {values: RULES, expectedRevision: 1}});
  sent.length = 0;
  for (const [path, body] of [
    ['water', {durationMs: 499}], ['water', {durationMs: '500'}], ['water', {durationMs: 1000.5}],
    ['water', {durationMs: 4999}], ['water', {durationMs: 5001}], ['water', {durationMs: 61000}], ['water', {duration: 500}], ['water', {origin: 'SIM'}],
    ['light', {lightOn: 'true'}], ['light', {lightOn: true, durationMs: 999}],
    ['light', {lightOn: true, durationMs: 86_400_001}], ['light', {autoResume: true}], ['stop', {resume: 1}]
  ]) await http('POST', `/commands/${path}`, {token, body, status: 400});
  assert.equal((await http('POST', '/commands/water', {token, body: {durationMs: 60001}, status: 400}))
    .code, 'INVALID_REQUEST');
  assert.equal(sent.length, 0);

  let afterAccepted;
  client.onPublish = (envelope, callback) => {
    callback();
    ack(envelope, 'running');
    ack(envelope, 'accepted');
    afterAccepted = storage.commands.get(CHAMBER, envelope.requestId).status;
    ack(envelope, 'failed', {data: {reasonCode: 'FAULT'}});
  };
  const scenarios = [
    ['water', undefined, {action: 'WATER_ONCE', durationMs: 17000, origin: 'WEB'}],
    ['water', {durationMs: 5000}, {action: 'WATER_ONCE', durationMs: 5000, origin: 'WEB'}],
    ['water', {durationMs: 60000}, {action: 'WATER_ONCE', durationMs: 60000, origin: 'WEB'}],
    ['light', {lightOn: false, durationMs: 86_400_000, origin: 'MP'},
      {action: 'SET_LIGHT', lightOn: false, durationMs: 86_400_000, origin: 'MP'}],
    ['light', {lightOn: true}, {action: 'SET_LIGHT', lightOn: true, origin: 'WEB'}],
    ['light', {lightOn: false, autoResume: true}, {action: 'UPDATE_CONFIG', config: {autoLight: true}, origin: 'WEB'}],
    ['stop', undefined, {action: 'STOP_ALL', origin: 'WEB'}],
    ['stop', {resume: true}, {action: 'UPDATE_CONFIG', config: {clearStop: true}, origin: 'WEB'}]
  ];
  for (const [path, body, data] of scenarios) {
    const first = await http('POST', `/commands/${path}`, {token, body});
    const {envelope} = sent.at(-1);
    assert.equal(validateMessage(COMMAND_TOPIC, envelope).ok, true);
    assert.deepEqual(envelope.data, data);
    assert.equal(first.status, 'running');
    assert.equal(afterAccepted, 'running');
    const final = await http('GET', `/commands/${first.requestId}`, {token});
    assert.equal(final.status, 'failed');
    assert.equal(final.reasonCode, 'FAULT');
  }
});

test('missing usable ACK returns 202 even without a broker callback, and a later ACK is queryable', {timeout: 8000}, async t => {
  const {storage, client, sent, http, owner, ack} = await setup(t);
  const {token} = await owner();
  client.onPublish = envelope => {
    ack(envelope, 'completed', {}, {retain: true});
    ack(envelope, 'completed', {source: 'SIM'});
    ack(envelope, 'completed', {data: {action: 'SET_LIGHT'}});
    ack(envelope, 'completed', {requestId: 'another-command'});
    ack(envelope, 'unexpected-status');
  };
  const pending = await http('POST', '/commands/stop', {token, status: 202});
  assert.equal(pending.status, 'pending');
  assert.equal(pending.ack, null);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM invalid_messages WHERE topic = ?').get(ACK_TOPIC).n, 1);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM message_receipts WHERE kind = ?').get('ack').n, 4);
  ack(sent[0].envelope, 'rejected', {data: {reasonCode: 'REJECTED_MAINT_OPEN', actualDurationMs: 0, safetyModeAfter: 'MAINT'}});
  client.emit('offline');
  const record = await http('GET', `/commands/${pending.requestId}`, {token});
  assert.equal(record.status, 'rejected');
  assert.equal(record.reasonCode, 'REJECTED_MAINT_OPEN');
  assert.equal(record.actualDurationMs, 0);
  assert.equal(record.safetyModeAfter, 'MAINT');
});

test('care profile save and reset publish best-effort configs after commit and still succeed offline', {timeout: 5000}, async t => {
  const {storage, client, sent, http, owner, ack} = await setup(t);
  const {token, user} = await owner();
  const rules = {...RULES, luxLowThreshold: 50};
  await http('PUT', '/care-profile', {token, body: {values: {...rules, luxLowThreshold: 75}, expectedRevision: 1}, status: 400});
  assert.equal(sent.length, 0);
  let savedAtPublish;
  client.onPublish = () => {
    savedAtPublish = storage.database.prepare('SELECT revision FROM care_profiles WHERE user_id = ?').get(user.id).revision;
  };
  const updated = await http('PUT', '/care-profile', {token, body: {values: rules, expectedRevision: 1}});
  const {envelope} = sent[0];
  assert.equal(savedAtPublish, updated.revision);
  assert.equal(envelope.requestId, updated.deviceSyncRequestId);
  assert.deepEqual(envelope.data, {action: 'UPDATE_CONFIG', config: rules, origin: 'CARE_PROFILE'});
  ack(envelope, 'completed');
  assert.equal((await http('GET', `/commands/${envelope.requestId}`, {token})).status, 'completed');
  await http('PUT', '/care-profile', {token, body: {values: DEFAULT_RULES, expectedRevision: 1}, status: 409});
  assert.equal(sent.length, 1);

  client.onPublish = (command, callback) => callback(new Error('private broker failure detail'));
  const reset = await http('POST', '/care-profile/reset', {token, body: {field: 'waterDurationSec', expectedRevision: 2}});
  assert.deepEqual(sent[1].envelope.data.config, {...rules, waterDurationSec: 5});
  const failure = await http('GET', `/commands/${reset.deviceSyncRequestId}`, {token});
  assert.equal(failure.status, 'failed');
  assert.equal(failure.reasonCode, 'MQTT_PUBLISH_FAILED');
  assert.equal(failure.ack, null);
  assert.equal((await http('POST', '/commands/stop', {token, status: 503})).code, 'MQTT_PUBLISH_FAILED');

  client.emit('offline');
  const offline = await http('POST', '/care-profile/reset', {token, body: {expectedRevision: 3}});
  assert.equal(offline.deviceSyncRequestId, null);
  assert.deepEqual(offline.values, DEFAULT_RULES);
  assert.equal((await http('GET', '/care-profile', {token})).revision, 4);
  assert.equal(sent.length, 3);
});

function record(storage, nodeId, bootId, seq, offsetMs, {kind = 'telemetry', source = 'REAL', retain = false, data} = {}) {
  const base = fixture(`${kind}-${kind === 'state' ? 'B' : nodeId}`);
  const sample = {...base, senderId: nodeId, source, bootId, seq, ...(data ? {data} : {})};
  const topic = `sproutsync/v1/${kind}/${nodeId}`;
  assert.equal(validateMessage(topic, sample).ok, true);
  storage.saveValidMessage(topic, sample, new Date(NOW + offsetMs).toISOString(), {retain});
}

test('confirm-online picks the newest eligible boot per node, audits one transaction and syncs B', async t => {
  const {app, storage, client, sent, http, owner, ack} = await setup(t);
  const {token, user} = await owner();
  await http('PUT', '/care-profile', {token, body: {values: RULES, expectedRevision: 1}});
  sent.length = 0;
  for (const nodeId of ['A', 'B', 'C']) {
    record(storage, nodeId, `${nodeId}-old`, 50, -32_000);
    record(storage, nodeId, `${nodeId}-new`, 1, -1000);
  }
  record(storage, 'B', 'B-alternate', 3, -2000);
  record(storage, 'B', 'B-old', 51, -31_000, {kind: 'state'});
  record(storage, 'B', 'B-new', 2, -1000, {kind: 'state'});
  record(storage, 'A', 'A-sim', 10, -200, {source: 'SIM'});
  const before = await http('GET', '/devices/sessions', {token});
  assert.equal(before.observationWindowMs, 60_000);
  assert.equal(before.active.B.bootId, 'B-old');
  assert.equal(before.hasPendingRebootCandidates, true);
  assert.equal(before.freshCandidates.length, 4);
  const devicesBefore = (await app.inject('/devices')).json();
  assert.ok(devicesBefore.every(device => device.hasFreshCandidate && !device.observedFresh));
  const consoleBefore = await http('GET', '/console/overview', {token});
  assert.equal(consoleBefore.devices.B.candidateBootId, 'B-new');
  assert.equal(consoleBefore.devices.B.candidateLastSeenAt, new Date(NOW - 1000).toISOString());

  client.onPublish = (envelope, callback) => { ack(envelope, 'completed'); callback(); };
  const evidence = '已现场重插三板并核对实时上报';
  const confirmed = await http('POST', '/devices/sessions/confirm-online', {token, body: {evidence}});
  assert.deepEqual(confirmed.results.map(result => [result.nodeId, result.bootId, result.confirmed]), [
    ['A', 'A-new', true], ['B', 'B-new', true], ['C', 'C-new', true]
  ]);
  assert.ok(confirmed.results.every(result => result.auditId > 0 && !result.safetyConfirmed));
  assert.deepEqual(sent.map(({envelope}) => envelope.data), [
    {action: 'UPDATE_CONFIG', config: {acceptNewSessions: true, ...RULES}, origin: 'SESSION_CONFIRMATION'}
  ]);
  assert.equal((await http('GET', `/commands/${confirmed.deviceSyncRequestId}`, {token})).status, 'completed');
  const audits = storage.database.prepare('SELECT * FROM session_confirmations ORDER BY id').all();
  assert.equal(audits.length, 3);
  assert.ok(audits.every(row => row.actor === `user:${user.id}` && row.evidence === evidence));
  assert.equal(audits[1].observed_seq, 2);
  assert.equal(audits[1].observed_received_at, new Date(NOW - 1000).toISOString());
  assert.equal(storage.listObservedSessions('A', {source: 'SIM'})[0].status, 'active');
  assert.ok(storage.listObservedSessions('B').filter(session => session.bootId !== 'B-new')
    .every(session => session.status === 'retired'));

  const after = await http('GET', '/devices/sessions', {token});
  assert.equal(after.active.B.bootId, 'B-new');
  assert.equal(after.hasPendingRebootCandidates, false);
  assert.deepEqual(after.freshCandidates, []);
  assert.ok((await app.inject('/devices')).json().every(device => device.observedFresh && !device.hasFreshCandidate));
  const consoleAfter = await http('GET', '/console/overview', {token});
  assert.equal(consoleAfter.devices.B.observedFresh, true);
  assert.equal(consoleAfter.devices.B.currentState.observedFresh, false);
  assert.equal(consoleAfter.devices.B.currentState.bootId, 'B-old');
  record(storage, 'B', 'B-new', 3, 0, {kind: 'state'});
  assert.equal((await http('GET', '/console/overview', {token})).devices.B.currentState.observedFresh, true);
  const repeat = await http('POST', '/devices/sessions/confirm-online', {token});
  assert.ok(repeat.results.every(result => result.outcome === 'no_fresh_candidate'));
  assert.equal(repeat.deviceSyncRequestId, null);
  assert.equal(sent.length, 1);
});

test('online candidate selection excludes collisions, replay, retained-only and future records without widening CLI', async t => {
  const {storage, client, sent, http, owner} = await setup(t);
  const {token} = await owner();
  for (const nodeId of ['A', 'B', 'C']) record(storage, nodeId, `${nodeId}-old`, 9, -80_000);
  record(storage, 'A', 'A-aged', 8, -61_000);
  record(storage, 'A', 'A-aged', 7, -200);
  record(storage, 'A', 'A-aged', 8, -200);
  record(storage, 'B', 'B-online-window', 1, -41_000);
  record(storage, 'B', 'B-future', 5, 500);
  record(storage, 'B', 'B-retained', 1, -500, {retain: true});
  record(storage, 'C', 'C-conflict', 2, -2000);
  record(storage, 'C', 'C-conflict', 2, -1000, {data: {pitchDeg: 15}});

  assert.deepEqual((await http('GET', '/devices/sessions', {token})).freshCandidates.map(row => row.bootId), ['B-online-window']);
  assert.equal(storage.confirmObservedSession('B', 'B-online-window', {
    expectedActiveBootId: 'B-old', expectedSeq: 1, actor: 'test', evidence: 'test', confirmedAt: NOW
  }).outcome, 'candidate_not_recent');
  for (const body of [{nodes: 'B'}, {nodes: ['D']}, {evidence: ' '}, {evidence: '🌱'.repeat(600)}]) {
    await http('POST', '/devices/sessions/confirm-online', {token, body, status: 400});
  }
  assert.deepEqual((await http('POST', '/devices/sessions/confirm-online', {token, body: {nodes: []}})).results, []);
  client.emit('offline');
  const result = await http('POST', '/devices/sessions/confirm-online', {token, body: {nodes: ['B', 'C', 'B']}});
  assert.deepEqual(result.results.map(row => [row.nodeId, row.confirmed]), [['B', true], ['C', false]]);
  assert.equal(result.deviceSyncRequestId, null);
  assert.equal(sent.length, 0);
  assert.equal(storage.listDevices({now: NOW}).find(row => row.nodeId === 'B').lastSeenAt, new Date(NOW - 41_000).toISOString());
  assert.equal(storage.listDevices({now: NOW}).find(row => row.nodeId === 'B').observedFresh, false);
  record(storage, 'B', 'B-online-window', 2, -100);
  assert.equal(storage.listDevices({now: NOW}).find(row => row.nodeId === 'B').observedFresh, true);
});

test('a failed audit write rolls back the entire confirm-online batch and leaves MQTT untouched', async t => {
  const {storage, sent, http, owner} = await setup(t);
  const {token} = await owner();
  for (const nodeId of ['A', 'B']) {
    record(storage, nodeId, `${nodeId}-old`, 50, -32000);
    record(storage, nodeId, `${nodeId}-new`, 1, -1000);
  }
  storage.database.exec(`CREATE TRIGGER reject_online_audit BEFORE INSERT ON session_confirmations
    WHEN NEW.node_id = 'B' BEGIN SELECT RAISE(ABORT, 'test audit failure'); END;`);
  await http('POST', '/devices/sessions/confirm-online', {token, status: 500});
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM session_confirmations').get().n, 0);
  const sessions = await http('GET', '/devices/sessions', {token});
  assert.equal(sessions.active.A.bootId, 'A-old');
  assert.equal(sessions.active.B.bootId, 'B-old');
  assert.equal(sessions.freshCandidates.length, 2);
  assert.equal(sent.length, 0);
});
