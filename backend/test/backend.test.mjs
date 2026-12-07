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
import {loadConfig, PROJECT_ROOT, INBOUND_SUBSCRIPTIONS} from '../src/config.mjs';
import {createMqttIngress, validateIncomingPayload} from '../src/mqtt-ingress.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';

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

test('QoS 0/1/1 and SUBACK are checked; reconnect restores subscriptions', async () => {
  const client = fakeTransport();
  let options;
  const ingress = createMqttIngress({
    config: loadConfig({}), logger: silent, onValidMessage() {}, onInvalidMessage() {},
    mqttClientFactory: (url, value) => { options = value; return client; }
  });
  client.emit('connect');
  assert.deepEqual(client.subscriptions[0], INBOUND_SUBSCRIPTIONS);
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
    assert.equal(health.commandHandling, 'disabled');
    assert.equal((await app.inject('/devices/D/telemetry')).statusCode, 400);
    assert.equal((await app.inject('/devices/B/telemetry?source=UNKNOWN')).statusCode, 400);
    assert.equal((await app.inject('/devices/B/telemetry?limit=201')).statusCode, 400);
  } finally { await app.close(); }
});

test('Fastify health distinguishes a running HTTP app from a connected/subscribed MQTT client', async () => {
  const app = await createApp({storage: new SqliteStorage(':memory:'), startMqtt: false});
  try {
    assert.deepEqual((await app.inject('/health')).json(), {
      ok: true, mqttConnected: false, subscriptionsReady: false, mqttError: null, commandHandling: 'disabled'
    });
    assert.deepEqual((await app.inject('/devices')).json(), []);
  } finally { await app.close(); }
});
