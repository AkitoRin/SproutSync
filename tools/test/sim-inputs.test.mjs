/** 只使用契约样例和 fake MQTT 客户端，不读取私有 .env，不连接真实 Broker。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {validateMessage} from '../../contract/mqtt-v1/validate.mjs';
import {PUBLISH_INTENT} from '../../contract/mqtt-v1/topics.mjs';
import {createSimScenario, parseCliArgs, runCli, sendSimScenario, validateSimScenario} from '../sim-inputs.mjs';

const env = {
  SPROUTSYNC_SIM_MQTT_URL: 'mqtt://example.invalid:1883',
  SPROUTSYNC_SIM_A_USERNAME: 'A', SPROUTSYNC_SIM_A_PASSWORD: 'test-only-A-private',
  SPROUTSYNC_SIM_C_USERNAME: 'C', SPROUTSYNC_SIM_C_PASSWORD: 'test-only-C-private'
};

function fakeFactory({connectionErrorAt, publishErrorAt, stallConnectAt, stallPublishAt, closeDuringPublishAt} = {}) {
  const calls = {connections: [], publications: [], closed: []};
  const factory = (url, options) => {
    const client = new EventEmitter();
    const index = calls.connections.length;
    calls.connections.push({url, options, client});
    client.publish = (topic, payload, publishOptions, callback) => {
      const publishIndex = calls.publications.length;
      calls.publications.push({topic, message: JSON.parse(payload), options: publishOptions, client});
      if (stallPublishAt === publishIndex) return;
      queueMicrotask(() => {
        if (closeDuringPublishAt === publishIndex) client.emit('close');
        else callback(publishErrorAt === publishIndex ? new Error('raw private connection error') : null);
      });
    };
    client.end = (force, options, callback) => { calls.closed.push({client, force}); callback(); };
    queueMicrotask(() => {
      if (stallConnectAt === index) return;
      if (connectionErrorAt === index) client.emit('error', new Error('raw private connection error'));
      else client.emit('connect', {returnCode: 0});
    });
    return client;
  };
  return {calls, factory};
}

test('fixed scenario uses SIM, valid contract and A/C own publication rights with shared C seq', () => {
  const scenario = createSimScenario({bootIdA: 'sim-a-reproducible', bootIdC: 'sim-c-reproducible'});
  assert.deepEqual(scenario.map(entry => entry.topic), [
    'sproutsync/v1/telemetry/A', 'sproutsync/v1/state/C',
    'sproutsync/v1/event/C', 'sproutsync/v1/state/C'
  ]);
  assert.equal(scenario[0].message.data.lux, 35);
  assert.deepEqual(scenario.filter(entry => entry.nodeId === 'C').map(entry => entry.message.seq), [0, 1, 2]);
  assert.equal(scenario[1].message.data.coverState, 'OPEN');
  assert.equal(scenario[2].message.data.eventCode, 'COVER_OPENED');
  assert.equal(scenario[3].message.data.coverState, 'CLOSED');
  assert.deepEqual(scenario.map(entry => entry.qos), [0, 1, 1, 1]);
  for (const entry of scenario) {
    assert.deepEqual(validateMessage(entry.topic, entry.message), {ok: true, errors: []});
    assert.equal(entry.message.source, 'SIM');
    assert.equal(entry.retain, false);
    assert.ok(PUBLISH_INTENT[entry.nodeId].includes(entry.topic));
    assert.equal(entry.topic.includes('/command/'), false);
  }
});

test('default and explicit dry-run never create a client or require credentials', async () => {
  for (const argv of [[], ['--dry-run'], ['--help'], ['--help', '--send']]) {
    const output = [];
    const result = await runCli(argv, {
      env: {}, log: line => output.push(line),
      mqttClientFactory() { assert.fail('dry-run/help must not create MQTT clients'); }
    });
    assert.ok(['dry-run', 'help'].includes(result.mode));
    assert.ok(output.length > 0);
  }
});

test('each generated run starts separate A/C sessions instead of reusing board identity', () => {
  const first = createSimScenario();
  const second = createSimScenario();
  assert.notEqual(first[0].message.bootId, second[0].message.bootId);
  assert.notEqual(first[1].message.bootId, second[1].message.bootId);
  assert.notEqual(first[0].message.bootId, first[1].message.bootId);
});

test('unknown/conflicting switches and invalid ranges cannot implicitly send', () => {
  for (const argv of [['--send', '--dry-run'], ['--Send'], ['--timeout-ms', '0'], ['--interval-ms', '-1'], ['--send=1']]) {
    assert.throws(() => parseCliArgs(argv));
  }
  assert.equal(parseCliArgs([]).mode, 'dry-run');
});

test('send requires separate A/C credentials, refuses SERVER and URL passwords before connecting', async () => {
  for (const changed of [
    {}, {...env, SPROUTSYNC_SIM_A_PASSWORD: ''}, {...env, SPROUTSYNC_SIM_C_USERNAME: 'SERVER'},
    {...env, SPROUTSYNC_SIM_A_USERNAME: 'B'},
    {...env, SPROUTSYNC_SIM_MQTT_URL: 'mqtt://user:private-password@example.invalid:1883'},
    {...env, SPROUTSYNC_SIM_MQTT_URL: 'http://example.invalid'},
    {...env, SPROUTSYNC_SIM_MQTT_URL: 'mqtt://example.invalid?password=private-password'}
  ]) {
    await assert.rejects(sendSimScenario({env: changed, mqttClientFactory() {
      assert.fail('invalid credentials/config must fail before creating a client');
    }, log() {}}), error => !error.message.includes('private-password'));
  }
});

test('send cannot publish REAL, retained or forged device inputs', async () => {
  const invalidScenarios = [
    scenario => { scenario[0].message.source = 'REAL'; },
    scenario => { scenario[0].retain = true; },
    scenario => { scenario[0].nodeId = 'C'; },
    scenario => { scenario[1].message.senderId = 'SERVER'; },
    scenario => { scenario[2].qos = 2; }
  ];
  for (const mutate of invalidScenarios) {
    const scenario = createSimScenario();
    mutate(scenario);
    assert.throws(() => validateSimScenario(scenario));
    await assert.rejects(sendSimScenario({scenario, env, mqttClientFactory() { assert.fail('unsafe scenario'); }}));
  }
});

test('explicit send uses distinct non-board client IDs and waits for all publish callbacks then closes', async () => {
  const {calls, factory} = fakeFactory();
  const output = [];
  const result = await runCli(['--send', '--interval-ms', '0'], {
    env, mqttClientFactory: factory, log: line => output.push(line)
  });
  assert.equal(result.published, 4);
  assert.equal(result.realDeviceVerification, false);
  assert.equal(calls.connections.length, 2);
  assert.equal(calls.connections[0].options.username, 'A');
  assert.equal(calls.connections[1].options.username, 'C');
  assert.notEqual(calls.connections[0].options.clientId, calls.connections[1].options.clientId);
  for (const {options} of calls.connections) {
    assert.match(options.clientId, /^sproutsync-sim-[AC]-/);
    assert.equal(options.reconnectPeriod, 0);
    assert.equal(options.queueQoSZero, false);
    assert.equal(options.protocolVersion, 4);
  }
  for (const publication of calls.publications) {
    assert.equal(publication.client, calls.connections[publication.message.senderId === 'A' ? 0 : 1].client);
    assert.equal(publication.options.retain, false);
  }
  assert.equal(calls.closed.length, 2);
  assert.ok(calls.closed.every(call => call.force));
  assert.ok(output.every(line => !line.includes(env.SPROUTSYNC_SIM_A_PASSWORD) && !line.includes(env.SPROUTSYNC_SIM_C_PASSWORD)));
});

test('connection and publish errors or closures stop the scenario and always clean up without private error text', async () => {
  for (const failure of [{connectionErrorAt: 0}, {connectionErrorAt: 1}, {publishErrorAt: 1}, {closeDuringPublishAt: 0}]) {
    const {calls, factory} = fakeFactory(failure);
    await assert.rejects(sendSimScenario({env, mqttClientFactory: factory, intervalMs: 0, log() {}}),
      error => !error.message.includes('raw private'));
    assert.equal(calls.closed.length, calls.connections.length);
    assert.ok(calls.publications.length < 4);
  }
});

test('connection and publish timeouts are bounded and close all attempted clients', async () => {
  for (const failure of [{stallConnectAt: 0}, {stallPublishAt: 0}]) {
    const {calls, factory} = fakeFactory(failure);
    await assert.rejects(sendSimScenario({env, mqttClientFactory: factory, intervalMs: 0, timeoutMs: 20, log() {}}), /超时/);
    assert.equal(calls.closed.length, calls.connections.length);
  }
});

test('initialization errors are sanitized and previously connected clients still close', async () => {
  const {calls, factory} = fakeFactory();
  await assert.rejects(sendSimScenario({
    env, intervalMs: 0, log() {}, mqttClientFactory(url, options) {
      if (options.username === 'C') throw new Error('raw private-password value');
      return factory(url, options);
    }
  }), error => error.message === 'C MQTT 客户端初始化失败');
  assert.equal(calls.connections.length, 1);
  assert.equal(calls.closed.length, 1);
});
