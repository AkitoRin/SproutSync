/**
 * 协议回归测试。
 *
 * 合法样例必须同时通过 Ajv 和带 Topic 语义的校验。错误样例用于防止
 * 后续重构又退回到只调用 JSON.parse 的弱校验。
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  ACL_MATRIX,
  parseTopic,
  PUBLISH_INTENT,
  SUBSCRIBE_INTENT
} from '../mqtt-v1/topics.mjs';
import {validateMessage, validateSchema} from '../mqtt-v1/validate.mjs';

const fixture = name => JSON.parse(readFileSync(
  fileURLToPath(new URL('../mqtt-v1/fixtures/' + name, import.meta.url)),
  'utf8'
));

// 每个元素都是 [fixture 文件名, MQTT Topic]。
// 刻意把 Topic 和 fixture 放在一起，因为信封不能脱离 Topic 单独完成校验。
const validSamples = [
  ['telemetry-A.valid.json', 'sproutsync/v1/telemetry/A'],
  ['telemetry-A.nulls.valid.json', 'sproutsync/v1/telemetry/A'],
  ['telemetry-B.valid.json', 'sproutsync/v1/telemetry/B'],
  ['telemetry-C.valid.json', 'sproutsync/v1/telemetry/C'],
  ['state-B.valid.json', 'sproutsync/v1/state/B'],
  ['event-C.valid.json', 'sproutsync/v1/event/C'],
  ['command-B.valid.json', 'sproutsync/v1/command/B'],
  ['ack-B.valid.json', 'sproutsync/v1/ack/B']
];

// 错误 fixture 覆盖结构错误、枚举错误和身份关系错误。
const invalidSamples = [
  ['telemetry-A.missing-quality.invalid.json', 'sproutsync/v1/telemetry/A'],
  ['telemetry-A.invalid-enum.invalid.json', 'sproutsync/v1/telemetry/A'],
  ['telemetry-A.sender-mismatch.invalid.json', 'sproutsync/v1/telemetry/A'],
  ['state-B.missing-data.invalid.json', 'sproutsync/v1/state/B'],
  ['state-B.invalid-enum.invalid.json', 'sproutsync/v1/state/B'],
  ['state-B.sender-mismatch.invalid.json', 'sproutsync/v1/state/B'],
  ['event-C.missing-event-code.invalid.json', 'sproutsync/v1/event/C'],
  ['event-C.invalid-enum.invalid.json', 'sproutsync/v1/event/C'],
  ['event-C.sender-mismatch.invalid.json', 'sproutsync/v1/event/C'],
  ['command-B.missing-request-id.invalid.json', 'sproutsync/v1/command/B'],
  ['command-B.invalid-enum.invalid.json', 'sproutsync/v1/command/B'],
  ['command-B.sender-mismatch.invalid.json', 'sproutsync/v1/command/B'],
  ['ack-B.missing-request-id.invalid.json', 'sproutsync/v1/ack/B'],
  ['ack-B.invalid-enum.invalid.json', 'sproutsync/v1/ack/B'],
  ['ack-B.sender-mismatch.invalid.json', 'sproutsync/v1/ack/B']
];

test('all valid fixtures pass Ajv JSON Schema 2020-12 and semantic checks', () => {
  for (const [name, topic] of validSamples) {
    const message = fixture(name);
    assert.equal(validateSchema(message), true, `${name} should satisfy Schema`);
    assert.deepEqual(validateMessage(topic, message), {ok: true, errors: []}, name);
  }
});

test('invalid fixtures cover missing fields, enum failures, and identity mismatches', () => {
  for (const [name, topic] of invalidSamples) {
    const message = fixture(name);
    assert.equal(validateMessage(topic, message).ok, false, name);
  }
});

test('Topic parser distinguishes sender suffix from command target suffix', () => {
  assert.deepEqual(parseTopic('sproutsync/v1/telemetry/A'), {
    kind: 'telemetry', id: 'A', identityRole: 'sender'
  });
  assert.deepEqual(parseTopic('sproutsync/v1/command/B'), {
    kind: 'command', id: 'B', identityRole: 'target'
  });
  for (const bad of [
    'sproutsync/v1/command/A',
    'sproutsync/v1/ack/C',
    'sproutsync/v1/state/D',
    'sproutsync/v2/telemetry/A',
    'sproutsync/v1/state/A/extra'
  ]) assert.equal(parseTopic(bad), null, bad);
});

test('Topic identity and payload identity are checked separately', () => {
  const message = fixture('telemetry-A.valid.json');
  const result = validateMessage('sproutsync/v1/telemetry/B', message);
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('senderId must match Topic'));

  const command = fixture('command-B.valid.json');
  assert.equal(validateMessage('sproutsync/v1/command/B', {
    ...command,
    senderId: 'B'
  }).ok, false);
});

test('Schema closes payload fields and enforces conditional command fields', () => {
  const telemetry = fixture('telemetry-A.valid.json');
  assert.equal(validateSchema({
    ...telemetry,
    data: {...telemetry.data, unexpected: 1}
  }), false);
  assert.equal(validateSchema({
    ...telemetry,
    unexpectedTopLevel: true
  }), false);
  assert.equal(validateSchema({
    ...telemetry,
    data: {...telemetry.data, lux: 'bright'}
  }), false);

  const command = fixture('command-B.valid.json');
  const {durationMs: _durationMs, ...withoutDuration} = command.data;
  assert.equal(validateSchema({...command, data: withoutDuration}), false);
  const {ttlMs: _ttlMs, ...withoutTtl} = command;
  assert.equal(validateSchema(withoutTtl), false);

  const state = fixture('state-B.valid.json');
  assert.equal(validateSchema({
    ...state,
    data: {...state.data, coverState: 'UNKNOWN'}
  }), false, 'coverState state needs quality');
});

test('Null sensor values require the matching quality key', () => {
  const message = fixture('telemetry-A.nulls.valid.json');
  const quality = {...message.quality};
  delete quality.soil;
  assert.equal(validateSchema({...message, quality}), true, 'shape remains valid');
  const result = validateMessage('sproutsync/v1/telemetry/A', {...message, quality});
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('soilMoisturePct null requires quality.soil'));
});

test('B null feedbackLux requires quality.feedbackLux rather than the A lux key', () => {
  const message = {
    ...fixture('telemetry-B.valid.json'),
    quality: {feedbackLux: 'invalid'},
    data: {feedbackLux: null}
  };
  assert.deepEqual(validateMessage('sproutsync/v1/telemetry/B', message), {ok: true, errors: []});

  // A 的 lux 质量键不能代替 B 的 feedbackLux，避免真实传感器故障报文被误判。
  const wrongQuality = {...message, quality: {lux: 'invalid'}};
  assert.equal(validateSchema(wrongQuality), true, 'quality key relationship needs semantic validation');
  const result = validateMessage('sproutsync/v1/telemetry/B', wrongQuality);
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('feedbackLux null requires quality.feedbackLux'));
});

test('Publish/subscribe intent matches the project routing table', () => {
  assert.deepEqual(PUBLISH_INTENT.A, [
    'sproutsync/v1/telemetry/A',
    'sproutsync/v1/state/A',
    'sproutsync/v1/event/A'
  ]);
  assert.deepEqual(SUBSCRIBE_INTENT.B, [
    'sproutsync/v1/telemetry/A',
    'sproutsync/v1/state/C',
    'sproutsync/v1/event/C',
    'sproutsync/v1/telemetry/C',
    'sproutsync/v1/command/B'
  ]);
  assert.deepEqual(ACL_MATRIX.SERVER.publish, ['sproutsync/v1/command/B']);
  assert.ok(ACL_MATRIX.SERVER.subscribe.includes('sproutsync/v1/ack/B'));
});

test('Schema artifact declares draft 2020-12 and five message branches', () => {
  const schema = JSON.parse(readFileSync(
    fileURLToPath(new URL('../mqtt-v1/message.schema.json', import.meta.url)),
    'utf8'
  ));
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(schema.oneOf.length, 5);
});
