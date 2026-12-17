import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.mjs';
import {loadConfig} from '../src/config.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';

function save(storage, node, seq, at, data, quality, {source = 'REAL', kind = 'telemetry', retain = false} = {}) {
  storage.saveValidMessage(`sproutsync/v1/${kind}/${node}`, {
    schemaVersion: 1, kind, senderId: node, source, seq, bootId: `analytics-${node}`,
    uptimeMs: seq * 1000, data, ...(quality ? {quality} : {})
  }, at, {retain});
}

async function setup(t, instant) {
  const storage = new SqliteStorage(':memory:');
  const app = await createApp({storage, config: loadConfig({}), startMqtt: false, clock: () => Date.parse(instant)});
  t.after(() => app.close());
  const query = async (suffix = '') => {
    const response = await app.inject('/api/v1/analytics' + suffix);
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };
  return {storage, query};
}

test('daily analytics scores valid SQLite readings and B/C status over China calendar boundaries', async t => {
  const {storage, query} = await setup(t, '2026-12-10T16:00:20.000Z');
  const beforeMidnight = '2026-12-10T15:59:50.000Z';
  const afterMidnight = '2026-12-10T16:00:00.000Z';
  const lightAndSoil = {lux: 'ok', soil: 'ok'};
  save(storage, 'A', 1, '2026-12-04T15:59:59.999Z', {lux: 5000}, {lux: 'ok'});
  save(storage, 'A', 2, beforeMidnight, {lux: 600, soilMoisturePct: 30}, lightAndSoil);
  save(storage, 'A', 3, beforeMidnight, {lux: 2400, soilMoisturePct: 70}, lightAndSoil);
  save(storage, 'A', 4, beforeMidnight, {soilMoisturePct: 20}, {soil: 'ok'});
  save(storage, 'A', 5, beforeMidnight, {soilMoisturePct: 0}, {soil: 'ok'});
  save(storage, 'A', 6, beforeMidnight, {lux: 6000, soilMoisturePct: 50}, {lux: 'stale', soil: 'calibrating'});
  save(storage, 'A', 7, beforeMidnight, {lux: 6000, soilMoisturePct: 50}, lightAndSoil, {retain: true});
  save(storage, 'A', 8, afterMidnight, {lux: null, soilMoisturePct: null}, {lux: 'invalid', soil: 'not_installed'});
  save(storage, 'A', 9, '2026-12-10T16:00:20.001Z', {lux: 5000}, {lux: 'ok'});
  save(storage, 'B', 1, '2026-12-10T15:59:00.000Z', {safetyMode: 'NORMAL', faultCode: 'NONE'}, null, {kind: 'state'});
  save(storage, 'B', 2, beforeMidnight, {feedbackLux: 9000}, {feedbackLux: 'ok'});
  save(storage, 'B', 3, afterMidnight, {feedbackLux: 2250}, {feedbackLux: 'ok'});
  save(storage, 'B', 4, '2026-12-10T16:00:01.000Z', {safetyMode: 'NORMAL', pumpMode: 'COOLDOWN'}, null, {kind: 'state'});
  save(storage, 'B', 5, '2026-12-10T16:00:09.000Z', {safetyMode: 'FAULT', faultCode: 'PUMP_FAULT'}, null, {kind: 'state'});
  save(storage, 'C', 1, beforeMidnight, {coverState: 'OPEN'}, {imu: 'ok'}, {kind: 'state'});
  save(storage, 'C', 2, '2026-12-10T16:00:12.000Z', {coverState: 'CLOSED'}, {imu: 'ok'}, {kind: 'state'});
  save(storage, 'C', 3, '2026-12-10T16:00:14.000Z', {coverState: 'CLOSED'}, {imu: 'ok'}, {kind: 'state', retain: true});
  save(storage, 'C', 4, '2026-12-10T16:00:15.000Z', {eventCode: 'FAULT_RAISED'}, null, {kind: 'event'});
  save(storage, 'A', 8, afterMidnight, {lux: 3000, soilMoisturePct: 50}, lightAndSoil, {source: 'SIM'});

  const body = await query();
  assert.equal(body.days, 7);
  assert.equal(body.rangeText, '2026/12/5 – 2026/12/11');
  assert.equal(body.formulaNote, '满分 100 = 光照达标(40) + 水分舒适(40) + 守护稳定(20)');
  assert.equal(body.daily.length, 7);
  assert.deepEqual(body.daily[0], {
    date: '12月5日', shortDate: '12/5', light: 0, water: 0, guard: 0, total: 0, lux: 0, soil: 0,
    note: '无有效光照样本；无有效土壤湿度样本；B 无状态，C 无状态'
  });
  assert.deepEqual(body.daily.slice(-2), [
    {date: '12月10日', shortDate: '12/10', light: 20, water: 20, guard: 15, total: 55, lux: 1500, soil: 30,
      note: 'A 光照 2 条；土壤舒适区 2/4 条；B 稳定 1/1（观察超时），C 稳定 1/1'},
    {date: '12月11日', shortDate: '12/11', light: 30, water: 0, guard: 10, total: 40, lux: 2250, soil: 0,
      note: 'B 参考光照 1 条；土壤探头待接入；B 稳定 1/2（故障），C 稳定 1/1（故障）'}
  ]);
  assert.deepEqual(body.breakdown, [
    {key: 'light', label: '光照达标', color: '#0a66d6', pct: '52.6%', avg: 7},
    {key: 'water', label: '水分舒适', color: '#ea7b2a', pct: '21.1%', avg: 3},
    {key: 'guard', label: '守护稳定', color: '#2b9e63', pct: '26.3%', avg: 4}
  ]);
  const simulation = await query('?source=SIM');
  assert.deepEqual(simulation.daily.at(-1), {
    date: '12月11日', shortDate: '12/11', light: 40, water: 40, guard: 0, total: 80, lux: 3000, soil: 50,
    note: 'A 光照 1 条；土壤舒适区 1/1 条；B 无状态，C 无状态'
  });
});

test('analytics aggregates over 200 samples, fills 30 days across years and returns zero for an empty source', async t => {
  const {storage, query} = await setup(t, '2027-01-01T00:00:20.000Z');
  const at = '2027-01-01T00:00:00.000Z';
  for (let seq = 1; seq <= 201; seq++) {
    save(storage, 'B', seq, at, {feedbackLux: seq === 1 ? 0 : 3000}, {feedbackLux: 'ok'}, {source: 'SIM'});
  }
  const empty = await query('?days=30');
  assert.ok(empty.daily.every(day => day.total === 0 && day.lux === 0 && day.soil === 0));
  assert.ok(empty.breakdown.every(item => item.pct === '0.0%' && item.avg === 0));

  save(storage, 'A', 1, at, {lux: 0, soilMoisturePct: 0}, {lux: 'ok', soil: 'ok'});
  // An actual zero from A is still a valid sample, so B's light must not replace it.
  save(storage, 'B', 1, at, {feedbackLux: 3000}, {feedbackLux: 'ok'});

  const body = await query('?days=30&source=SIM');
  assert.equal(body.days, 30);
  assert.equal(body.rangeText, '2026/12/3 – 2027/1/1');
  assert.equal(body.daily.length, 30);
  assert.ok(body.daily.slice(0, -1).every(day => day.total === 0));
  assert.deepEqual(body.daily.at(-1), {
    date: '1月1日', shortDate: '1/1', light: 40, water: 0, guard: 0, total: 40, lux: 2985, soil: 0,
    note: 'B 参考光照 201 条；无有效土壤湿度样本；B 无状态，C 无状态'
  });

  const measured = (await query('?days=30')).daily.at(-1);
  assert.equal(measured.lux, 0);
  assert.match(measured.note, /A 光照 1 条；土壤舒适区 0\/1 条/);
});

test('guard marks unknown C reports and caps B after a gap even when its latest report is fresh', async t => {
  const {storage, query} = await setup(t, '2026-12-11T12:00:20.000Z');
  save(storage, 'B', 1, '2026-12-11T11:58:00.000Z', {safetyMode: 'NORMAL'}, null, {kind: 'state'});
  save(storage, 'B', 2, '2026-12-11T12:00:00.000Z', {safetyMode: 'MAINT'}, null, {kind: 'state'});
  save(storage, 'C', 1, '2026-12-11T12:00:00.000Z', {coverState: 'UNKNOWN'}, {imu: 'ok'}, {kind: 'state'});
  const day = (await query()).daily.at(-1);
  assert.equal(day.guard, 5);
  assert.match(day.note, /B 稳定 2\/2（观察超时），C 稳定 0\/1/);
});
