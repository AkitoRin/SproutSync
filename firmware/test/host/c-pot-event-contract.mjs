import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {validateMessage} from '../../../contract/mqtt-v1/validate.mjs';

const output = process.argv[2] === '--capture' ? readFileSync(process.argv[3], 'utf8') :
  execFileSync(process.argv[2], ['--emit'], {encoding: 'utf8'});
const codes = [];
const guards = [];
for (const line of output.split(/\r?\n/).filter(line => line.startsWith('JSON '))) {
  const [, topic, payload] = /^JSON (\S+) (.*)$/.exec(line);
  const message = JSON.parse(payload);
  const result = validateMessage(topic, message);
  assert.equal(result.ok, true, result.errors.join('; '));
  if (topic === 'sproutsync/v1/state/C') {
    assert.equal(message.quality.potTilt, message.quality.imu);
    assert.equal(message.data.coverState, 'UNKNOWN');
    guards.push(message.data.safetyMode);
    continue;
  }
  assert.equal(topic, 'sproutsync/v1/event/C');
  assert.equal(message.quality.imu, 'ok');
  assert.equal(Object.hasOwn(message.data, 'coverState'), false);
  codes.push(message.data.eventCode);
}
assert.deepEqual(guards, ['INIT', 'MAINT', 'MAINT', 'MAINT', 'MAINT', 'NORMAL', 'NORMAL', 'NORMAL',
  'INIT', 'INIT', 'NORMAL', 'INIT', 'NORMAL']);
assert.deepEqual(codes, ['POT_TIPPED', 'POT_UPRIGHT', 'POT_UPRIGHT', 'POT_UPRIGHT']);
console.log('PASS C pot event encoder vs Ajv: tipped, upright, and reconnect announcement');
