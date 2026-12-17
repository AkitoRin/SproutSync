/**
 * 真实本机 MQTT Broker + SQLite 文件 + HTTP 集成测试。
 * 遥测与状态使用 SIM，命令回执使用模拟 B。测试使用独立回环进程。
 * 设置 SPROUTSYNC_TEST_MOSQUITTO_PATH 指向已有 mosquitto.exe 后运行。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer, createConnection} from 'node:net';
import {mkdtempSync, rmSync, writeFileSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import mqtt from 'mqtt';
import {createApp} from '../src/app.mjs';
import {ACK_TOPIC, COMMAND_TOPIC, loadConfig} from '../src/config.mjs';

const fixture = name => JSON.parse(readFileSync(fileURLToPath(
  new URL(`../../contract/mqtt-v1/fixtures/${name}`, import.meta.url)), 'utf8'));
const silent = {log() {}, error() {}};

async function availablePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => socket.listen(0, '127.0.0.1', resolve).once('error', reject));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function waitFor(check, message, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(message);
}

test('isolated Mosquitto loopback persists SIM readings and an emulated B command ACK across restart', {
  skip: !process.env.SPROUTSYNC_TEST_MOSQUITTO_PATH,
  timeout: 30000
}, async t => {
  const directory = mkdtempSync(resolve(tmpdir(), 'sproutsync-mqtt-integration-'));
  t.after(() => rmSync(directory, {recursive: true}));
  const port = await availablePort();
  const confPath = resolve(directory, 'mosquitto.conf');
  writeFileSync(confPath, `listener ${port} 127.0.0.1\nallow_anonymous true\npersistence false\nlog_dest stdout\n`);
  const broker = spawn(process.env.SPROUTSYNC_TEST_MOSQUITTO_PATH, ['-c', confPath], {
    windowsHide: true, stdio: ['ignore', 'inherit', 'inherit']
  });
  let spawnError;
  broker.on('error', error => { spawnError = error; });
  let publisher;
  let app;
  try {
    await waitFor(async () => {
      if (spawnError) throw spawnError;
      if (broker.exitCode !== null) throw new Error(`test Broker exited with code ${broker.exitCode}`);
      return new Promise(resolve => {
        const socket = createConnection({host: '127.0.0.1', port});
        socket.once('connect', () => { socket.destroy(); resolve(true); });
        socket.once('error', () => { socket.destroy(); resolve(false); });
        socket.setTimeout(300, () => { socket.destroy(); resolve(false); });
      });
    }, 'test Broker did not start');
    if (spawnError) throw spawnError;
    publisher = await mqtt.connectAsync(`mqtt://127.0.0.1:${port}`, {
      protocolVersion: 4, clientId: 'sproutsync-sim-integration-publisher',
      reconnectPeriod: 0, connectTimeout: 3000
    });
    const state = {
      ...fixture('state-B.valid.json'), source: 'SIM', senderId: 'C',
      bootId: 'sim-c-integration', seq: 1, quality: {imu: 'ok'},
      data: {coverState: 'CLOSED'}
    };
    // 新订阅收到 retained CLOSED，只存历史，不能成为当前安全状态。
    await publisher.publishAsync('sproutsync/v1/state/C', JSON.stringify(state), {qos: 1, retain: true});
    const config = {...loadConfig({}), mqttUrl: `mqtt://127.0.0.1:${port}`,
      mqttClientId: 'sproutsync-sim-integration-server', dbPath: resolve(directory, 'integration.sqlite')};
    app = await createApp({config, logger: silent});
    let baseUrl = await app.listen({host: '127.0.0.1', port: 0});
    const get = async path => (await fetch(baseUrl + path)).json();
    await waitFor(async () => (await get('/health')).subscriptionsReady, 'subscriptions not ready');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(await get('/devices/C/state?source=SIM'), null);

    const newer = {...state, seq: 21, uptimeMs: 21000, data: {coverState: 'OPEN'}};
    await publisher.publishAsync('sproutsync/v1/state/C', JSON.stringify(newer), {qos: 1, retain: false});
    await waitFor(async () => (await get('/devices/C/state?source=SIM'))?.seq === 21, 'new state missing');
    await publisher.publishAsync('sproutsync/v1/state/C', JSON.stringify({
      ...state, seq: 20, uptimeMs: 20000
    }), {qos: 1});
    await new Promise(resolve => setTimeout(resolve, 100));
    const current = await get('/devices/C/state?source=SIM');
    assert.equal(current.seq, 21);
    assert.equal(JSON.parse(current.payloadJson).data.coverState, 'OPEN');
    assert.equal(current.metadata.qos, 1);
    assert.equal(current.trustedForControl, false);

    const telemetry = {...fixture('telemetry-B.valid.json'), source: 'SIM', bootId: 'sim-b-integration', seq: 7};
    await publisher.publishAsync('sproutsync/v1/telemetry/B', JSON.stringify(telemetry), {qos: 0});
    await publisher.publishAsync('sproutsync/v1/telemetry/B', JSON.stringify(telemetry), {qos: 0});
    await publisher.publishAsync('sproutsync/v1/telemetry/B', JSON.stringify({
      ...telemetry, seq: 8, data: {feedbackLux: 'invalid'}
    }), {qos: 0});
    const rows = await waitFor(async () => {
      const value = await get('/devices/B/telemetry?source=SIM');
      return value.length === 1 ? value : null;
    }, 'telemetry not stored');
    assert.equal(rows[0].feedbackLux, 92.5);
    assert.deepEqual(await get('/devices/B/telemetry'), []);

    const signup = await app.inject({method: 'POST', url: '/api/v1/auth/register',
      payload: {login: 'loopback-user', password: 'test-password'}});
    assert.equal(signup.statusCode, 201, signup.payload);
    const headers = {authorization: `Bearer ${signup.json().token}`};
    const binding = await app.inject({method: 'POST', url: '/api/v1/chambers/bind', headers,
      payload: {method: 'code', payload: 'SS-CHAMBER-B01', claimCode: 'SPROUT-B01'}});
    assert.equal(binding.statusCode, 200, binding.payload);
    await publisher.subscribeAsync(COMMAND_TOPIC, {qos: 1});
    const delivery = once(publisher, 'message', {signal: AbortSignal.timeout(5000)});
    const send = Promise.resolve(app.inject({method: 'POST', url: '/api/v1/commands/stop', headers}));
    const [topic, payload, packet] = await delivery;
    assert.equal(topic, COMMAND_TOPIC);
    assert.equal(packet.qos, 1);
    assert.equal(packet.retain, false);
    const command = JSON.parse(payload);
    assert.equal(command.data.action, 'STOP_ALL');
    const ack = {...fixture('ack-B.valid.json'), bootId: 'loopback-emulated-b', requestId: command.requestId,
      data: {action: 'STOP_ALL', status: 'completed'}};
    await publisher.publishAsync(ACK_TOPIC, JSON.stringify(ack), {qos: 1, retain: false});
    const response = await send;
    assert.equal(response.statusCode, 200, response.payload);
    assert.deepEqual(response.json().ack, ack);

    await app.close();
    app = await createApp({config, logger: silent, startMqtt: false});
    baseUrl = await app.listen({host: '127.0.0.1', port: 0});
    const persisted = await get('/devices/B/telemetry?source=SIM');
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].bootId, telemetry.bootId);
    assert.equal(persisted[0].feedbackLux, 92.5);
    const audited = await app.inject({url: `/api/v1/commands/${command.requestId}`, headers});
    assert.equal(audited.statusCode, 200, audited.payload);
    assert.equal(audited.json().status, 'completed');
    assert.deepEqual(audited.json().ack, ack);
  } finally {
    await app?.close();
    await publisher?.endAsync(true);
    if (broker.pid && broker.exitCode === null) {
      const exited = once(broker, 'exit');
      broker.kill();
      await exited;
    }
  }
});
