/** 对照 A 节点 C99 编码器实际输出与 @sproutsync/contract Ajv 契约。 */
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {validateMessage} from '../../../contract/mqtt-v1/validate.mjs';

const output = process.argv[2] === '--capture' ? readFileSync(process.argv[3], 'utf8') :
  execFileSync(process.argv[2], ['--emit'], {encoding: 'utf8'});
const messages = output.split(/\r?\n/).filter(line => line.startsWith('JSON '));
assert.equal(messages.length, 4);
const parsed = [];
for (const line of messages) {
  const [, topic, payload] = /^JSON (\S+) (.*)$/.exec(line);
  const message = JSON.parse(payload);
  const result = validateMessage(topic, message);
  assert.equal(result.ok, true, `${topic}: ${result.errors.join('; ')}`);
  parsed.push(message);
}
assert.equal(parsed[0].quality.soil, 'calibrating');
assert.equal(parsed[0].data.soilRaw, 1420);
assert.equal(parsed[0].data.soilMoisturePct, null);
assert.equal(parsed[0].quality.air, 'not_installed');
assert.equal(parsed[1].quality.soil, 'ok');
assert.equal(parsed[1].data.soilRaw, 1210);
assert.equal(parsed[1].data.soilMoisturePct, 55);
assert.equal(parsed[2].quality.air, 'ok');
// The firmware stores these readings as C float values before encoding.
assert.ok(Math.abs(parsed[2].data.temperatureC - 23.6) < 1e-5);
assert.ok(Math.abs(parsed[2].data.humidityPct - 58.2) < 1e-5);
assert.equal(parsed[3].quality.lux, 'invalid');
assert.equal(parsed[3].quality.soil, 'invalid');
assert.equal(parsed[3].quality.air, 'invalid');
console.log('PASS A encoder vs Ajv: calibrating/calibrated soil, E53_IA1 air, and fault nulls (host-only)');
