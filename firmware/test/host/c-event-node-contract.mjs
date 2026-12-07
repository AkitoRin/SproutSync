/** @file c-event-node-contract.mjs @brief 启用盖子状态机时对照 MQTT v1 Schema。 */
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {validateMessage} from '../../../contract/mqtt-v1/validate.mjs';

const output = execFileSync(process.argv[2], ['--emit'], {encoding: 'utf8'});
const messages = output.split(/\r?\n/).filter(line => line.startsWith('JSON '));
assert.equal(messages.length, 14);
let eventCount = 0;
for (const line of messages) {
  const [, topic, payload] = /^JSON (\S+) (.*)$/.exec(line);
  const result = validateMessage(topic, JSON.parse(payload));
  assert.equal(result.ok, true, `${topic}: ${result.errors.join('; ')}`);
  if (topic === 'sproutsync/v1/event/C') ++eventCount;
}
assert.equal(eventCount, 2);
console.log('PASS C event encoder vs Ajv: state/event messages with configured ranges');
