import assert from 'node:assert/strict';
import {mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateMessage} from '../../../contract/mqtt-v1/validate.mjs';

const [mode, outputDirectory, ...outputs] = process.argv.slice(2);
assert.ok(mode === '--prepare' || mode === '--check');
const commandTopic = 'sproutsync/v1/command/B';
const stateTopic = 'sproutsync/v1/state/B';
const ackTopic = 'sproutsync/v1/ack/B';
const fixtureDirectory = fileURLToPath(new URL('../../../contract/mqtt-v1/fixtures/', import.meta.url));
const payloadDirectory = resolve(outputDirectory, 'b-command-cases');
mkdirSync(payloadDirectory, {recursive: true});

const base = () => ({
  schemaVersion: 1, kind: 'command', senderId: 'SERVER', targetNodeId: 'B',
  requestId: 'test-command', issuedAtMs: 1704067200000, ttlMs: 6000,
  data: {action: 'WATER_ONCE', durationMs: 5000}
});
const cases = [];
const add = (name, value, policy) => cases.push({name, value, json: JSON.stringify(value), policy});
for (const file of readdirSync(fixtureDirectory).filter(name => name.startsWith('command-B.'))) {
  add(file, JSON.parse(readFileSync(join(fixtureDirectory, file), 'utf8')));
}
for (const data of [
  {action: 'SET_LIGHT', lightOn: true},
  {action: 'SET_LIGHT', lightOn: false, durationMs: 1},
  {action: 'STOP_ALL', origin: 'front panel'},
  {action: 'UPDATE_CONFIG', config: {}},
  {action: 'UPDATE_CONFIG', config: {luxLowThreshold: 5000}},
  {action: 'UPDATE_CONFIG', config: {
    luxLowThreshold: 50, soilDryThresholdPct: 60, waterDurationSec: 17, waterCooldownSec: 600,
    clearStop: true, autoLight: true, acceptNewSessions: true
  }}
]) {
  const message = {...base(), data};
  delete message.ttlMs;
  add(data.action, message);
}
for (const key of ['schemaVersion', 'kind', 'senderId', 'targetNodeId', 'requestId', 'issuedAtMs', 'ttlMs', 'data']) {
  const message = base();
  delete message[key];
  add('missing-' + key, message);
}
for (const [key, values] of Object.entries({
  schemaVersion: ['1', 2], kind: ['state', null], senderId: ['C', 'server'],
  targetNodeId: ['A', 'b'], ttlMs: [0, -1, 0.25, 9007199254740992],
  issuedAtMs: [-1, 0.25, '123', 9007199254740992], requestId: ['', '\u00a0\t', null, '启'.repeat(21), '🌱-id']
})) {
  for (const [index, value] of values.entries()) add(key + '-' + index, {...base(), [key]: value});
}
for (const data of [{action: 'WATER_ONCE'}, {action: 'WATER_ONCE', durationMs: 0},
  {action: 'WATER_ONCE', durationMs: 1, surprise: true}, {action: 'SET_LIGHT', lightOn: 'true'},
  {action: 'STOP_ALL', origin: ' '}, {action: 'STOP_ALL', config: []}, null, [], {}]) {
  add('data-variant', {...base(), data});
}
for (const durationMs of [4999, 5000, 5001, 10000, 17000, 60000, 60001, 61000]) {
  add('water-' + durationMs, {...base(), data: {action: 'WATER_ONCE', durationMs}});
}
add('unexpected-envelope', {...base(), source: 'SIM'});
add('63-byte-id', {...base(), requestId: 'a'.repeat(63)});
add('64-byte-id', {...base(), requestId: 'a'.repeat(64)}, 0);
add('unicode-byte-limit', {...base(), requestId: '启'.repeat(22)}, 0);
add('missing-light-on', {...base(), data: {action: 'SET_LIGHT'}}, 1);
add('missing-update-config', {...base(), data: {action: 'UPDATE_CONFIG'}}, 2);
for (const config of [
  {luxLowThreshold: 49}, {luxLowThreshold: 5001}, {soilDryThresholdPct: 14},
  {soilDryThresholdPct: 61}, {waterMaxSec: 3}, {waterDurationSec: 0}, {waterDurationSec: 4},
  {waterDurationSec: 5.5}, {waterDurationSec: '10'}, {waterDurationSec: 61}, {waterCooldownSec: 59},
  {waterCooldownSec: 601}, {clearStop: 'true'}, {autoLight: null}, {acceptNewSessions: 1}, {other: true}
]) add('local-config-policy', {...base(), data: {action: 'UPDATE_CONFIG', config}}, 2);

const json = JSON.stringify(base());
for (const [name, raw] of [
  ['duplicate', json.replace('"ttlMs":6000', '"ttlMs":1,"ttlMs":6000')],
  ['escaped-key-duplicate', json.replace('"ttlMs":6000', '"ttl\\u004ds":1,"ttlMs":6000')],
  ['escaped-nul', json.replace('test-command', 'test\\u0000command')],
  ['trailing-json', json + '{}'], ['truncated', json.slice(0, -1)], ['json-leading-zero', json.replace('6000', '06000')]
]) cases.push({name, json: raw, policy: 0});

let shared = 0;
let policyCases = 0;
if (mode === '--prepare') {
  const plan = cases.map((test, index) => {
    const path = join(payloadDirectory, index + '.json');
    writeFileSync(path, test.json, 'utf8');
    return ['--parse', path];
  });
  writeFileSync(outputs[0], JSON.stringify(plan), 'utf8');
  process.exit(0);
}

const [resultsFile, ...captures] = outputs;
assert.equal(captures.length, 3);
const results = JSON.parse(readFileSync(resultsFile, 'utf8'));
assert.equal(results.length, cases.length);
for (const [index, test] of cases.entries()) {
  const result = results[index];
  const label = test.name + ' case ' + index + ': ' + result.stdout + ' ' + result.stderr;
  if (test.policy !== undefined) {
    assert.equal(result.status, test.policy, label);
    ++policyCases;
  } else {
    const expected = validateMessage(commandTopic, test.value).ok;
    assert.ok([0, 1, 2, 3].includes(result.status), label);
    assert.equal(result.status === 3, expected, label);
    ++shared;
  }
}

let stateFrames = 0;
let ackFrames = 0;
const reasons = new Set();
const modes = new Set();
for (const capture of captures) {
  const output = readFileSync(capture, 'utf8');
  const lastSeq = new Map();
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('PASS ')) console.log(line);
    else if (line === '' || line.startsWith('[SproutSync]')) continue;
    else {
      const [topic, payload] = line.split('\t');
      assert.ok(topic === stateTopic || topic === ackTopic, line);
      const message = JSON.parse(payload);
      const validation = validateMessage(topic, message);
      assert.ok(validation.ok, line + '\n' + validation.errors.join('\n'));
      assert.ok(message.seq > (lastSeq.get(message.bootId) ?? -1), line);
      lastSeq.set(message.bootId, message.seq);
      if (topic === stateTopic) {
        ++stateFrames;
        modes.add(message.data.safetyMode);
        assert.ok(message.data.pumpMode !== 'RUNNING' || message.data.lightOn === false, line);
        if (['POT_TIPPED', 'COVER_OPEN', 'MANUAL_STOP'].includes(message.data.faultCode)) {
          assert.ok(!message.data.lightOn && message.data.pumpMode !== 'RUNNING', line);
        }
      } else {
        ++ackFrames;
        reasons.add(message.data.reasonCode);
      }
    }
  }
}
assert.equal(modes.size, 4);
for (const reason of ['ABORTED_SAFETY', 'REJECTED_DUPLICATE', 'REJECTED_RETAINED', 'REJECTED_REQUIRE_COVER',
  'REJECTED_POT_UNCONFIRMED', 'REJECTED_POT_TIPPED']) {
  assert.ok(reasons.has(reason), reason);
}
assert.ok(stateFrames > 0 && ackFrames > 0);
console.log('PASS B Ajv: ' + shared + ' command comparisons, ' + policyCases +
  ' local/syntax rejections, ' + stateFrames + ' state frames, ' + ackFrames + ' ACK frames.');
