import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_WATER_SECONDS, WATER_PRESETS, parseWaterSeconds, waterProgress } from '../src/utils/water.js'

test('custom watering accepts every whole second from 5 to 60 and only three shortcuts', () => {
  assert.equal(DEFAULT_WATER_SECONDS, 5)
  assert.deepEqual(WATER_PRESETS, [10, 30, 60])
  for (let seconds = 5; seconds <= 60; seconds++) {
    assert.equal(parseWaterSeconds(String(seconds)), seconds)
    assert.equal(parseWaterSeconds(seconds), seconds)
  }
})

test('invalid input is rejected without truncation, coercion or rounding', () => {
  for (const input of ['', ' ', '4', '61', '100', '5.0', '5.5', '-10', '1e1', '30秒', '5a',
    4, 61, 5.1, NaN, Infinity, true, null, [10], undefined]) {
    assert.equal(parseWaterSeconds(input), null)
  }
})

test('countdown waits for acceptance and then a stop receipt even after time runs out', () => {
  const start = Date.parse('2026-12-16T01:00:00Z')
  const command = {status: 'pending', command: {data: {durationMs: 17000}}}
  assert.equal(waterProgress(command, start), '等待 B 板受理')
  command.status = 'accepted'
  assert.equal(waterProgress(command, start), 'B 板已受理')
  command.ackedAt = new Date(start).toISOString()
  assert.equal(waterProgress(command, start - 1000), '预计剩余 17 秒')
  assert.equal(waterProgress(command, start + 16001), '预计剩余 1 秒')
  assert.equal(waterProgress(command, start + 17000), '等待停泵回执')
})
