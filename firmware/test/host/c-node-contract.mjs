/** 检查 C99 编码器实际输出；替身传感器数据只用于测试，不是 REAL 设备证据。 */
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {validateMessage} from '../../../contract/mqtt-v1/validate.mjs';

const output = process.argv[2] === '--capture' ? readFileSync(process.argv[3], 'utf8') :
  execFileSync(process.argv[2], ['--emit'], {encoding: 'utf8'});
const messages = output.split(/\r?\n/).filter(line => line.startsWith('JSON '));
assert.equal(messages.length, 4);
for (const line of messages) {
  const [, topic, payload] = /^JSON (\S+) (.*)$/.exec(line);
  const message = JSON.parse(payload);
  const result = validateMessage(topic, message);
  assert.equal(result.ok, true, `${topic}: ${result.errors.join('; ')}`);
}
console.log('PASS C encoder vs Ajv: telemetry/state with valid and invalid IMU (host-only)');
