/**
 * 离线对照生产 C 解析器与 Node/Ajv 契约。子进程使用真实 SDK cJSON，
 * 测试 payload 写入 firmware/artifacts 或旧版 __AGENT 输出目录。
 */
import assert from 'node:assert/strict';
import {mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, join, relative, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateMessage} from '../../../contract/mqtt-v1/validate.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const options = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  const option = process.argv[i];
  if (!['--executable', '--output-directory', '--prepare', '--results'].includes(option) || !process.argv[i + 1]) {
    throw new Error('用法: node input-protocol-cases.mjs --executable <exe> --output-directory <测试产物目录>');
  }
  options.set(option, process.argv[i + 1]);
}
const executable = resolve(options.get('--executable') ?? join(projectRoot, '__AGENT/scratch/firmware-host-tests/input-protocol.exe'));
const outputDirectory = resolve(options.get('--output-directory') ?? join(projectRoot, '__AGENT/scratch/firmware-host-tests'));
const allowedRoots = ['firmware/artifacts', '__AGENT'].map(dir => join(projectRoot, dir));
if (!allowedRoots.some(root => {
  const outputRelative = relative(root, outputDirectory);
  return !outputRelative.startsWith('..') && !isAbsolute(outputRelative);
})) throw new Error('测试输出目录应位于 firmware/artifacts 或 __AGENT 内。');
const payloadDirectory = join(outputDirectory, 'input-protocol-cases');
mkdirSync(payloadDirectory, {recursive: true});

const topics = {a: 'sproutsync/v1/telemetry/A', c: 'sproutsync/v1/telemetry/C',
  state: 'sproutsync/v1/state/C', event: 'sproutsync/v1/event/C'};
const base = (kind, senderId, data, quality) => ({schemaVersion: 1, kind, senderId,
  bootId: `old-boot-${senderId}-0001`, seq: 0, uptimeMs: 12500, source: 'SIM',
  ...(quality === undefined ? {} : {quality}), data});
const a = () => base('telemetry', 'A', {lux: 42.5}, {lux: 'ok'});
const state = () => base('state', 'C', {coverState: 'CLOSED'}, {imu: 'ok'});
const event = () => base('event', 'C', {eventCode: 'COVER_OPENED', coverState: 'OPEN'}, {imu: 'ok'});
const cases = [];
const add = (name, topic, message, fields) => cases.push({name, topic, payload: Buffer.from(JSON.stringify(message)), message: structuredClone(message), fields});
const raw = (name, topic, payload, reason) => cases.push({name, topic, payload: Buffer.isBuffer(payload) ? payload : Buffer.from(payload), receiverLimit: reason});

// 原契约 fixtures 直接复用；B state 结构可合法用于 C，故仅替换正常 sender。
const fixtures = join(projectRoot, 'contract/mqtt-v1/fixtures');
for (const name of readdirSync(fixtures).filter(name => /^(telemetry-A|event-C|state-B)\..*\.json$/.test(name))) {
  const message = JSON.parse(readFileSync(join(fixtures, name), 'utf8'));
  const topic = name.startsWith('telemetry-A') ? topics.a : name.startsWith('event-C') ? topics.event : topics.state;
  if (name.startsWith('state-B') && !name.includes('sender-mismatch')) message.senderId = 'C';
  add(`fixture-${name}`, topic, message);
}
add('sim-a-values', topics.a, a(), {kind: 0, source: 1, luxPresent: 1, luxValid: 1, lux: 42.5});
add('sim-a-soil-calibrating', topics.a, base('telemetry', 'A',
  {lux: 200, soilRaw: 1420, soilMoisturePct: null, temperatureC: null, humidityPct: null},
  {lux: 'ok', soil: 'calibrating', air: 'not_installed'}),
  {luxValid: 1, soilRawPresent: 1, soilRawValid: 1, soilRaw: 1420, soilPctPresent: 1, soilPctValid: 0, soilCalibrating: 1});
add('sim-a-soil-ok', topics.a, base('telemetry', 'A',
  {lux: 200, soilRaw: 1200, soilMoisturePct: 52.5},
  {lux: 'ok', soil: 'ok'}),
  {luxValid: 1, soilRawPresent: 1, soilRawValid: 1, soilRaw: 1200, soilPctPresent: 1, soilPctValid: 1, soilMoisturePct: 52.5, soilQualityOk: 1});
add('sim-c-state', topics.state, state(), {kind: 1, source: 1, coverPresent: 1, imuValid: 1, coverState: 2});
add('sim-c-event', topics.event, event(), {kind: 2, source: 1, coverPresent: 1, imuValid: 1, coverState: 1, eventCode: 'COVER_OPENED'});
const cAngles = JSON.parse(readFileSync(join(fixtures, 'telemetry-C.valid.json'), 'utf8'));
add('c-angles-with-both-axes', topics.c, cAngles, {kind: 3, source: 0, pitchDeg: 34.2, rollDeg: -2.1});
add('c-pitch-only', topics.c, base('telemetry', 'C', {pitchDeg: -12.5}, {imu: 'ok'}),
  {pitchDeg: -12.5, rollDeg: null});
add('c-roll-only', topics.c, base('telemetry', 'C', {rollDeg: 90}, {imu: 'ok'}),
  {pitchDeg: null, rollDeg: 90});
add('c-angles-null', topics.c, base('telemetry', 'C', {pitchDeg: null, rollDeg: null}, {imu: 'invalid'}),
  {pitchDeg: null, rollDeg: null});
add('c-angles-invalid-quality', topics.c, {...cAngles, quality: {imu: 'stale'}},
  {pitchDeg: null, rollDeg: null});
add('c-angles-missing-imu-quality', topics.c, {...cAngles, quality: {other: 'ok'}},
  {pitchDeg: null, rollDeg: null});
add('c-angles-null-needs-imu-key', topics.c, base('telemetry', 'C', {pitchDeg: null}, {other: 'ok'}));
add('c-angles-invalid-value', topics.c, {...cAngles, data: {pitchDeg: 'tilted'}});
add('c-angles-required', topics.c, {...cAngles, data: {lux: 20}});
add('c-angles-topic-sender-mismatch', topics.c, {...cAngles, senderId: 'A'});
const realA = a(); realA.source = 'REAL'; add('real-label-preserved', topics.a, realA, {source: 0});
const noLux = a(); noLux.data = {temperatureC: -4.5}; noLux.quality = {air: 'ok'};
add('valid-without-lux', topics.a, noLux, {luxPresent: 0, luxValid: 0});
const explicitBadLux = structuredClone(noLux); explicitBadLux.quality.lux = 'invalid';
add('explicit-bad-lux-without-value', topics.a, explicitBadLux,
  {luxPresent: 0, luxValid: 0, luxQualityPresent: 1, luxQualityOk: 0});
const explicitGoodLux = structuredClone(noLux); explicitGoodLux.quality.lux = 'ok';
add('explicit-good-lux-without-value', topics.a, explicitGoodLux,
  {luxPresent: 0, luxValid: 0, luxQualityPresent: 1, luxQualityOk: 1});
add('valid-state-without-cover-quality', topics.state, base('state', 'C', {faultCode: 'NONE'}), {coverPresent: 0, imuValid: 0});
add('explicit-bad-imu-without-cover', topics.state, base('state', 'C', {faultCode: 'NONE'}, {imu: 'invalid'}),
  {coverPresent: 0, imuQualityPresent: 1, imuValid: 0});
add('valid-event-without-cover-quality', topics.event, base('event', 'C', {eventCode: 'SENSOR_STARTED'}), {coverPresent: 0, imuValid: 0});
const missingLuxQuality = a(); missingLuxQuality.quality = {air: 'ok'};
add('quality-missing-cannot-infer-lux', topics.a, missingLuxQuality, {luxPresent: 1, luxValid: 0});
const missingImuQuality = state(); missingImuQuality.quality = {other: 'ok'};
add('quality-missing-cannot-infer-imu', topics.state, missingImuQuality, {coverPresent: 1, imuValid: 0});
const nullLux = a(); nullLux.data.lux = null; nullLux.quality.lux = 'invalid';
add('null-lux-invalid', topics.a, nullLux, {luxPresent: 1, luxValid: 0});
const nullWithoutQuality = a(); nullWithoutQuality.data.lux = null; nullWithoutQuality.quality = {air: 'ok'};
add('null-lux-needs-key', topics.a, nullWithoutQuality);

for (const quality of ['ok', 'stale', 'invalid', 'not_installed', 'calibrating']) {
  const message = a(); message.quality.lux = quality;
  add(`quality-${quality}`, topics.a, message, {luxValid: Number(quality === 'ok')});
}
for (const quality of ['good', '', null, 0]) {
  const message = a(); message.quality.lux = quality; add(`quality-invalid-${String(quality)}`, topics.a, message);
}
for (const [field, values] of Object.entries({seq: [-1, 0.5, 9007199254740991, 9007199254740992],
  uptimeMs: [-1, 1.5, 9007199254740991, 9007199254740992], schemaVersion: [0, 2, '1', null],
  source: ['MOCK', '', 0, null], bootId: ['', ' ', '\t\r\n', '\u00a0\u3000', 'legacy-boot-session']})) {
  for (const [index, value] of values.entries()) { const message = a(); message[field] = value; add(`${field}-${index}`, topics.a, message); }
}
for (const field of ['schemaVersion', 'kind', 'senderId', 'data', 'bootId', 'seq', 'uptimeMs', 'source', 'quality']) {
  const message = a(); delete message[field]; add(`missing-${field}`, topics.a, message);
}
for (const extra of [{unexpected: 1}, {requestId: 'unexpected'}, {issuedAtMs: 0}]) add(`extra-root-${Object.keys(extra)[0]}`, topics.a, {...a(), ...extra});
for (const [field, value] of Object.entries({lux: -1, soilRaw: -1, soilMoisturePct: 101, humidityPct: -1, temperatureC: 'hot', feedbackLux: -1, pitchDeg: 'tilted', unexpected: 0})) {
  const message = a(); message.data[field] = value; add(`telemetry-data-invalid-${field}`, topics.a, message);
}
const allData = a(); allData.data = {lux: 0, soilRaw: 9007199254740991, soilMoisturePct: 35.5,
  temperatureC: -8, humidityPct: 100, feedbackLux: 23, pitchDeg: -50, rollDeg: 180};
add('all-telemetry-fields', topics.a, allData);
const allNulls = structuredClone(allData); for (const key of Object.keys(allNulls.data)) allNulls.data[key] = null;
allNulls.quality = {lux: 'invalid', soil: 'invalid', air: 'not_installed', feedbackLux: 'invalid', imu: 'invalid'};
add('all-null-fields-valid-keys', topics.a, allNulls);
delete allNulls.quality.feedbackLux; add('feedback-null-needs-own-quality', topics.a, allNulls);
const fullState = state(); fullState.data = {coverState: 'UNKNOWN', safetyMode: 'MAINT', pumpMode: 'COOLDOWN', lightOn: false, faultCode: 'NONE'};
add('all-state-fields', topics.state, fullState, {coverState: 0});
for (const [field, value] of Object.entries({coverState: 'SHUT', safetyMode: 'BAD', pumpMode: 'WATER', lightOn: 1, faultCode: ' ', extra: 1})) {
  const message = state(); message.data[field] = value; add(`state-field-invalid-${field}`, topics.state, message);
}
const missingStateQuality = state(); delete missingStateQuality.quality; add('cover-needs-quality', topics.state, missingStateQuality);
const fullEvent = event(); fullEvent.data.pitchDeg = 12.5; fullEvent.data.rollDeg = -25; fullEvent.data.faultCode = 'NONE'; add('all-event-fields', topics.event, fullEvent);
for (const [field, value] of Object.entries({eventCode: ' ', coverState: 'SHUT', faultCode: ' ', pitchDeg: null, rollDeg: 'bad', extra: 1})) {
  const message = event(); message.data[field] = value; add(`event-field-invalid-${field}`, topics.event, message);
}
add('event-pitch-needs-quality', topics.event, base('event', 'C', {eventCode: 'TILT', pitchDeg: 1}));
for (const key of ['', ' ', '\u00a0', '\u3000']) { const message = a(); message.quality[key] = 'ok'; add(`quality-key-${key.codePointAt(0) ?? 'empty'}`, topics.a, message); }
const extendedQuality = a(); extendedQuality.quality['未来传感器'] = 'calibrating'; add('quality-extensible-key', topics.a, extendedQuality);
const wrongSender = a(); wrongSender.senderId = 'C'; add('topic-sender-mismatch', topics.a, wrongSender);
add('topic-kind-mismatch', topics.state, event());
for (const [index, value] of [null, [], 1, 'text'].entries()) add(`root-wrong-type-${index}`, topics.a, value);
for (const [index, value] of [null, [], {}, 'text'].entries()) {
  const message = a(); message.quality = value; add(`quality-wrong-type-${index}`, topics.a, message);
}
for (const [index, value] of [null, [], {}, 'text'].entries()) {
  const message = a(); message.data = value; add(`data-wrong-type-${index}`, topics.a, message);
}
const maxBoot = a(); maxBoot.bootId = 'b'.repeat(63); add('boot-exact-byte-limit', topics.a, maxBoot);
const unicodeBoot = a(); unicodeBoot.bootId = '启'.repeat(21); add('boot-unicode-63-bytes', topics.a, unicodeBoot);
const maxEvent = event(); maxEvent.data.eventCode = 'e'.repeat(63); add('event-exact-byte-limit', topics.event, maxEvent);
const literalBackslash = a(); literalBackslash.bootId = 'literal-\\u0000'; add('literal-backslash-u0000', topics.a, literalBackslash);
const emojiBoot = a(); emojiBoot.bootId = 'session-🌱'; add('surrogate-pair-normal-json', topics.a, emojiBoot);
const rawA = JSON.stringify(a());
raw('duplicate-root', topics.a, rawA.replace('"seq":0', '"seq":0,"seq":1'), '重复键：Node JSON.parse 会覆盖前值，接收端拒绝歧义');
raw('duplicate-escaped-root', topics.a, rawA.replace('"seq":0', '"seq":0,"s\\u0065q":1'), '解码后重复键');
raw('duplicate-data', topics.a, rawA.replace('"lux":42.5', '"lux":42.5,"lux":1'), 'data 重复键');
raw('duplicate-quality', topics.a, rawA.replace('"lux":"ok"', '"lux":"ok","lux":"invalid"'), 'quality 重复键');
raw('trailing-garbage', topics.a, rawA + 'garbage', 'JSON 后有尾随垃圾');
raw('second-json', topics.a, rawA + '{}', '同一 payload 中有第二个 JSON 值');
raw('truncated-json', topics.a, rawA.slice(0, -1), 'JSON 未闭合');
raw('empty-payload', topics.a, '', 'payload 不能为空');
raw('raw-nul', topics.a, Buffer.concat([Buffer.from(rawA), Buffer.from([0])]), 'payload 内含 NUL');
raw('escaped-nul', topics.a, rawA.replace('old-boot-A-0001', 'boot\\u0000hidden'), '解码后的 NUL 不适合 C 字符串');
raw('unpaired-surrogate', topics.a, rawA.replace('old-boot-A-0001', 'boot\\ud800'), '孤立代理项不是可用 UTF-8 标识');
raw('raw-control', topics.a, rawA.replace('old-boot-A-0001', 'boot\nnew'), 'JSON 字符串中有未转义控制字符');
raw('bad-utf8', topics.a, Buffer.from(rawA.replace('old-boot-A-0001', 'boot#new')).map(value => value === 35 ? 0xff : value), '无效 UTF-8');
raw('too-deep', topics.a, '{"data":' + '['.repeat(10) + '0' + ']'.repeat(10) + '}', '超过固定信封所需嵌套深度');
for (const number of ['01', '1.', '1e', '+1', '--1', '.5', 'NaN', 'Infinity']) raw(`bad-number-${number.replace(/\W/g, 'x')}`, topics.a, rawA.replace('"seq":0', `"seq":${number}`), '非法 JSON 数字');
for (const number of ['1e400', '-1e400']) raw(`nonfinite-${number}`, topics.a, rawA.replace('42.5', number), '非有限数值被 Schema 与接收端拒绝');
const longBoot = a(); longBoot.bootId = 'b'.repeat(64); raw('boot-over-limit', topics.a, JSON.stringify(longBoot), 'bootId 接收资源上限 63 字节');
raw('numeric-token-over-sdk-limit', topics.a, rawA.replace('42.5', '0.' + '0'.repeat(100) + '1'), '固定 SDK cJSON 的数字 token 缓存上限 63 字节');
const longEvent = event(); longEvent.data.eventCode = 'e'.repeat(64); raw('event-over-limit', topics.event, JSON.stringify(longEvent), 'eventCode 接收资源上限 63 字节');
raw('payload-over-limit', topics.a, rawA + ' '.repeat(769), 'payload 接收资源上限 768 字节');
raw('topic-over-limit', 'x'.repeat(64), rawA, 'Topic 接收资源上限 63 字节');
const bTelemetry = base('telemetry', 'B', {feedbackLux: 3}, {feedbackLux: 'ok'});
raw('unsupported-b-telemetry', 'sproutsync/v1/telemetry/B', JSON.stringify(bTelemetry),
  '本模块只接收 telemetry/A、telemetry/C、state/C、event/C');
const whitePadded = Buffer.from(' \t\n' + rawA + '\r\n ');
cases.push({name: 'json-whitespace-accepted', topic: topics.a, payload: whitePadded, message: a()});
cases.push({name: 'payload-exact-byte-limit', topic: topics.a,
  payload: Buffer.from(rawA + ' '.repeat(768 - Buffer.byteLength(rawA))), message: a()});

let matched = 0;
let receiverLimits = 0;
const plan = cases.map((test, index) => {
  const path = join(payloadDirectory, `${String(index).padStart(3, '0')}-${test.name}.json`);
  if (!options.has('--results')) writeFileSync(path, test.payload);
  return [test.topic, path];
});
if (options.has('--prepare')) {
  writeFileSync(options.get('--prepare'), JSON.stringify(plan), 'utf8');
  process.exit(0);
}
const captured = options.has('--results') ? JSON.parse(readFileSync(options.get('--results'), 'utf8')) : null;
if (captured !== null) assert.equal(captured.length, cases.length);
for (const [index, test] of cases.entries()) {
  const expected = test.receiverLimit ? false : validateMessage(test.topic, test.message).ok;
  const result = captured?.[index] ?? spawnSync(executable, plan[index], {encoding: 'utf8', maxBuffer: 64 * 1024, windowsHide: true});
  assert.ifError(result.error);
  assert.equal(result.status, expected ? 0 : 2, `${test.name}: expected ${expected ? 'ACCEPT' : 'REJECT'}, output=${result.stdout} ${result.stderr}`);
  if (expected) {
    const decoded = JSON.parse(result.stdout);
    assert.equal(decoded.bootId, test.message.bootId, test.name);
    assert.equal(decoded.seq, test.message.seq, test.name);
    assert.equal(decoded.uptimeMs, test.message.uptimeMs, test.name);
    for (const [field, value] of Object.entries(test.fields ?? {})) assert.equal(decoded[field], value, `${test.name}: ${field}`);
  }
  if (test.receiverLimit) ++receiverLimits;
  else ++matched;
}
console.log(`PASS input protocol: ${cases.length} cases (${matched} Ajv comparisons, ${receiverLimits} explicit receiver/syntax restrictions)`);
console.log('Restrictions: duplicate keys, trailing/partial JSON, NUL, UTF-8, depth, finite numbers, resource limits, subscribed Topic subset.');
console.log(`Test payloads: ${payloadDirectory}`);
