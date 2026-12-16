/**
 * backend 的契约与链路测试：全部使用 SIM fixture 与内存 SQLite，
 * 不连接真实 Broker，通过结果不能冒充真板子或真实 Mosquitto 的证据。
 * 覆盖：入站校验（Schema/Topic/超长/非 UTF-8/命令主题拒绝）、SUBACK 与
 * 重连恢复订阅、报文元数据与接收时间、REAL/SIM 隔离、HTTP 参数校验与健康检查。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createApp} from '../src/app.mjs';
import {ACK_TOPIC, COMMAND_TOPIC, loadConfig, PROJECT_ROOT, INBOUND_SUBSCRIPTIONS} from '../src/config.mjs';
import {createMqttIngress, validateIncomingPayload} from '../src/mqtt-ingress.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';
import {createConsoleService} from '../src/v1/console.mjs';

const fixture = name => JSON.parse(readFileSync(
  fileURLToPath(new URL(`../../contract/mqtt-v1/fixtures/${name}`, import.meta.url)), 'utf8'
));
const silent = {log() {}, error() {}};

/** 模拟 MQTT 传输事件，校验客户端行为；此处不代表真实 Broker 或开发板。 */
function fakeTransport(grants = Object.entries(INBOUND_SUBSCRIPTIONS).map(([topic, value]) => ({topic, qos: value.qos}))) {
  const client = new EventEmitter();
  client.subscriptions = [];
  client.subscribe = (topics, callback) => {
    client.subscriptions.push(topics);
    callback(null, grants);
  };
  client.end = (force, options, callback) => { callback?.(); };
  return client;
}

test('B feedbackLux SIM fixture passes ingress, including null sensor failures', () => {
  const message = {...fixture('telemetry-B.valid.json'), source: 'SIM'};
  assert.equal(validateIncomingPayload('sproutsync/v1/telemetry/B', JSON.stringify(message)).ok, true);
  message.data.feedbackLux = null;
  message.quality.feedbackLux = 'invalid';
  assert.equal(validateIncomingPayload('sproutsync/v1/telemetry/B', JSON.stringify(message)).ok, true);
});

test('wrong sender, malformed JSON/UTF-8, excessive payload and command are rejected', () => {
  const message = fixture('telemetry-B.valid.json');
  const mismatch = validateIncomingPayload('sproutsync/v1/telemetry/A', JSON.stringify(message));
  assert.ok(mismatch.errors.includes('senderId must match Topic'));
  for (const payload of ['{', Buffer.from([0xff]), 'x'.repeat(8193)]) {
    assert.equal(validateIncomingPayload('sproutsync/v1/telemetry/B', payload).ok, false);
  }
  assert.equal(validateIncomingPayload('sproutsync/v1/command/B', JSON.stringify(fixture('command-B.valid.json'))).ok, false);
});

test('default database path is fixed to the project, independently of process cwd', () => {
  assert.equal(loadConfig({}).dbPath, resolve(PROJECT_ROOT, 'data/sproutsync.sqlite'));
  assert.equal(loadConfig({SPROUTSYNC_DB_PATH: ':memory:'}).dbPath, ':memory:');
  assert.throws(() => loadConfig({SPROUTSYNC_SERVER_PORT: '3000abc'}));
  assert.throws(() => loadConfig({SPROUTSYNC_MQTT_URL: 'mqtt://user:secret@example.invalid'}));
});

test('telemetry, state, event and ack/B QoS are checked and reconnect restores subscriptions', async () => {
  const client = fakeTransport();
  let options;
  const ingress = createMqttIngress({
    config: loadConfig({}), logger: silent, onValidMessage() {}, onInvalidMessage() {},
    mqttClientFactory: (url, value) => { options = value; return client; }
  });
  client.emit('connect');
  assert.deepEqual(client.subscriptions[0], {
    'sproutsync/v1/telemetry/+': {qos: 0}, 'sproutsync/v1/state/+': {qos: 1},
    'sproutsync/v1/event/+': {qos: 1}, 'sproutsync/v1/ack/B': {qos: 1}
  });
  assert.equal(options.protocolVersion, 4);
  assert.equal(ingress.status.subscriptionsReady, true);
  client.emit('close');
  assert.equal(ingress.status.connected, false);
  assert.equal(ingress.status.subscriptionsReady, false);
  client.emit('connect');
  assert.equal(client.subscriptions.length, 2);
  assert.equal(ingress.status.subscriptionsReady, true);
  await ingress.close();
});

test('ack/B passes only its own contract while publishing validates command/B and requires a connection', async () => {
  const ack = fixture('ack-B.valid.json');
  assert.equal(validateIncomingPayload(ACK_TOPIC, JSON.stringify(ack)).ok, true);
  assert.equal(validateIncomingPayload(ACK_TOPIC, JSON.stringify({...ack, requestId: undefined})).ok, false);
  assert.equal(validateIncomingPayload(ACK_TOPIC, JSON.stringify({...ack, senderId: 'A'})).ok, false);
  assert.equal(validateIncomingPayload('sproutsync/v1/ack/A', JSON.stringify(ack)).ok, false);

  const client = fakeTransport();
  const sent = [];
  client.publish = (topic, payload, options, callback) => {
    sent.push({topic, command: JSON.parse(payload), options});
    callback();
  };
  const ingress = createMqttIngress({config: loadConfig({}), logger: silent, mqttClientFactory: () => client});
  try {
    const water = fixture('command-B.valid.json');
    assert.throws(() => ingress.publishCommand(water), {code: 'MQTT_NOT_CONNECTED', statusCode: 503});
    client.emit('connect');
    const actions = [water.data, {action: 'SET_LIGHT', lightOn: false}, {action: 'STOP_ALL'},
      {action: 'UPDATE_CONFIG', config: {autoLight: true}}];
    for (const data of actions) {
      const command = {...water, data};
      assert.throws(() => ingress.publishCommand({...command, targetNodeId: 'C'}), /Invalid command\/B envelope/);
      await ingress.publishCommand(command);
      assert.deepEqual(sent.at(-1), {topic: COMMAND_TOPIC, command, options: {qos: 1, retain: false}});
    }
    assert.equal(sent.length, actions.length);
  } finally { await ingress.close(); }
});

test('SUBACK rejection, missing grants and QoS downgrade do not report ready', async () => {
  for (const grants of [
    [],
    Object.keys(INBOUND_SUBSCRIPTIONS).map(topic => ({topic, qos: 128})),
    Object.keys(INBOUND_SUBSCRIPTIONS).map(topic => ({topic, qos: 0}))
  ]) {
    const client = fakeTransport(grants);
    const ingress = createMqttIngress({
      config: loadConfig({}), logger: silent, onValidMessage() {}, onInvalidMessage() {},
      mqttClientFactory: () => client
    });
    client.emit('connect');
    assert.equal(ingress.status.connected, true);
    assert.equal(ingress.status.subscriptionsReady, false);
    assert.ok(ingress.status.lastError);
    await ingress.close();
  }
});

test('MQTT packet metadata and server receipt UTC reach the consumer', async () => {
  const client = fakeTransport();
  const received = [];
  const ingress = createMqttIngress({
    config: loadConfig({}), logger: silent, mqttClientFactory: () => client,
    onValidMessage: result => received.push(result), onInvalidMessage() {},
    clock: () => new Date('2026-11-17T12:00:00.000Z')
  });
  client.emit('message', 'sproutsync/v1/telemetry/B',
    Buffer.from(JSON.stringify({...fixture('telemetry-B.valid.json'), source: 'SIM'})),
    {retain: true, qos: 1, dup: true});
  assert.deepEqual(received[0].metadata, {retain: true, qos: 1, dup: true});
  assert.equal(received[0].receivedAt, '2026-11-17T12:00:00.000Z');
  await ingress.close();
});

test('ingress processing failure is observable and does not throw through MQTT event loop', async () => {
  const client = fakeTransport();
  const ingress = createMqttIngress({
    config: loadConfig({}), logger: silent, mqttClientFactory: () => client,
    onValidMessage() { throw new Error('simulated disk write failure'); }, onInvalidMessage() {}
  });
  assert.doesNotThrow(() => client.emit('message', 'sproutsync/v1/telemetry/B',
    JSON.stringify({...fixture('telemetry-B.valid.json'), source: 'SIM'})));
  assert.equal(ingress.status.lastError, 'message processing failed');
  await ingress.close();
});

test('Fastify pipeline persists valid SIM data and isolates invalid Schema', async () => {
  const client = fakeTransport();
  const storage = new SqliteStorage(':memory:');
  const app = await createApp({storage, logger: silent, mqttClientFactory: () => client});
  try {
    client.emit('connect');
    const message = {...fixture('telemetry-B.valid.json'), source: 'SIM'};
    client.emit('message', 'sproutsync/v1/telemetry/B', JSON.stringify(message), {qos: 0});
    client.emit('message', 'sproutsync/v1/telemetry/B', JSON.stringify(message), {dup: true, qos: 0});
    client.emit('message', 'sproutsync/v1/telemetry/B', JSON.stringify({...message, data: {feedbackLux: 'bad'}}));
    const real = await app.inject('/devices/B/telemetry');
    assert.deepEqual(real.json(), []);
    const sim = await app.inject('/devices/B/telemetry?source=SIM');
    assert.equal(sim.json().length, 1);
    assert.equal(sim.json()[0].feedbackLux, 92.5);
    assert.equal(sim.json()[0].source, 'SIM');
    assert.equal(storage.database.prepare('SELECT COUNT(*) AS n FROM invalid_messages').get().n, 1);
    const health = (await app.inject('/health')).json();
    assert.equal(health.mqttConnected, true);
    assert.equal(health.subscriptionsReady, true);
    assert.equal(health.commandHandling, 'enabled');
    assert.equal((await app.inject('/devices/D/telemetry')).statusCode, 400);
    assert.equal((await app.inject('/devices/B/telemetry?source=UNKNOWN')).statusCode, 400);
    assert.equal((await app.inject('/devices/B/telemetry?limit=201')).statusCode, 400);
  } finally { await app.close(); }
});

test('Fastify health distinguishes a running HTTP app from a connected/subscribed MQTT client', async () => {
  const app = await createApp({storage: new SqliteStorage(':memory:'), startMqtt: false});
  try {
    assert.deepEqual((await app.inject('/health')).json(), {
      ok: true, mqttConnected: false, subscriptionsReady: false, mqttError: null, commandHandling: 'enabled'
    });
    assert.deepEqual((await app.inject('/devices')).json(), []);
  } finally { await app.close(); }
});


test('C pot events drive a separate live posture, respecting source, sequence and boot confirmation', async () => {
  const storage = new SqliteStorage(':memory:');
  let now = Date.parse('2026-12-15T08:00:00Z');
  const app = await createApp({storage, startMqtt: false, clock: () => now});
  const save = (kind, seq, data, {bootId = 'sim-tilt-one', imu = 'ok', retain = false} = {}) => {
    const topic = 'sproutsync/v1/' + kind + '/C';
    const message = {schemaVersion: 1, senderId: 'C', source: 'SIM', kind, bootId, seq,
      uptimeMs: seq * 1000, quality: {imu}, data};
    assert.equal(validateIncomingPayload(topic, JSON.stringify(message)).ok, true);
    storage.saveValidMessage(topic, message, new Date(now).toISOString(), {retain});
  };
  const consoleService = createConsoleService({
    config: loadConfig({}), repository: storage, store: {getCareProfile: () => null},
    chambers: {current: () => ({chamber: {source: 'SIM'}})}, clock: () => now,
    getHealth: () => ({ok: true, mqttConnected: false, subscriptionsReady: false, commandHandling: 'enabled'})
  });
  const alerts = () => consoleService.overview({user: {id: 'test'}, authMethod: 'PASSWORD'}).alerts.map(alert => alert.code);
  const potTilt = async () => {
    const response = await app.inject('/devices?source=SIM');
    assert.equal(response.statusCode, 200);
    return response.json().find(device => device.nodeId === 'C').potTilt;
  };
  const tipped = {eventCode: 'POT_TIPPED', pitchDeg: 60, rollDeg: 0};
  const upright = {eventCode: 'POT_UPRIGHT', pitchDeg: 1, rollDeg: 0};
  try {
    save('state', 1, {coverState: 'CLOSED'});
    save('event', 3, tipped);
    assert.equal((await potTilt()).state, 'TIPPED');
    assert.ok(alerts().includes('POT_TIPPED'));
    assert.deepEqual((await app.inject('/devices')).json(), []);

    save('event', 2, upright);
    save('event', 30, upright, {retain: true});
    assert.equal((await potTilt()).state, 'TIPPED');
    assert.equal(JSON.parse((await app.inject('/devices/C/state?source=SIM')).json().payloadJson).data.coverState, 'CLOSED');

    now += 31_000;
    assert.equal((await potTilt()).state, 'UNKNOWN');
    assert.ok(alerts().includes('POT_TILT_UNCONFIRMED'));
    save('telemetry', 4, {pitchDeg: 60, rollDeg: 0});
    assert.equal((await potTilt()).state, 'TIPPED');
    save('telemetry', 5, {pitchDeg: null, rollDeg: null}, {imu: 'invalid'});
    assert.equal((await potTilt()).state, 'UNKNOWN');
    save('event', 6, upright);
    assert.equal((await potTilt()).state, 'UPRIGHT');
    assert.equal(alerts().some(code => code.startsWith('POT_')), false);

    save('event', 1, tipped, {bootId: 'sim-tilt-two'});
    assert.equal((await potTilt()).state, 'UNKNOWN');
    assert.equal(storage.confirmObservedSession('C', 'sim-tilt-two', {
      source: 'SIM', expectedActiveBootId: 'sim-tilt-one', expectedSeq: 1,
      actor: 'test', evidence: 'SIM test', confirmedAt: now
    }).confirmed, true);
    assert.equal(await potTilt(), null);
    save('event', 2, tipped, {bootId: 'sim-tilt-two'});
    assert.equal((await potTilt()).state, 'TIPPED');
  } finally { await app.close(); }
});
