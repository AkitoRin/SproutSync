import {CHINA_OFFSET_HOURS, CHINA_OFFSET_MS, DAY_MS, chinaDayIndex} from '../china-calendar.mjs';
import {hasStateFault, LIGHT_TARGET_LUX, SOIL_MIN, SOIL_MAX} from './care-rules.mjs';

const BREAKDOWN = [
  {key: 'light', label: '光照达标', color: '#0a66d6'},
  {key: 'water', label: '水分舒适', color: '#ea7b2a'},
  {key: 'guard', label: '守护稳定', color: '#2b9e63'}
];

function dayLabels(timestamp) {
  const date = new Date(timestamp + CHINA_OFFSET_MS);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  return {
    key: date.toISOString().slice(0, 10), fullDate: `${year}/${month}/${day}`,
    date: `${month}月${day}日`, shortDate: `${month}/${day}`
  };
}

function guardHistory(repository, range, maxAgeMs) {
  const days = new Map();
  for (const row of repository.iterateCareGuard(range)) {
    const received = Date.parse(row.receivedAt);
    const day = dayLabels(received).key;
    if (!days.has(day)) days.set(day, {});
    const nodes = days.get(day);
    recordGuard(nodes, row.nodeId, received, maxAgeMs, row.eventFault ? null : JSON.parse(row.payloadJson));
  }
  return days;
}

export function recordGuard(nodes, node, received, maxAgeMs, state) {
  const report = nodes[node] ??= {total: 0, healthy: 0, lastAt: null, gap: false, fault: false};
  if (!state) {
    report.fault = true;
    return;
  }
  const {data, quality} = state;
  const fault = hasStateFault(data);
  const healthy = node === 'B' ? ['NORMAL', 'MAINT'].includes(data.safetyMode) :
    quality?.imu === 'ok' && ['OPEN', 'CLOSED'].includes(data.coverState);
  report.total += 1;
  if (healthy && !fault) report.healthy += 1;
  report.fault ||= fault;
  report.gap ||= report.lastAt !== null && received - report.lastAt > maxAgeMs;
  report.lastAt = received;
}

export function dailyGuard(nodes, endOfWindow, maxAgeMs) {
  let score = 0;
  const notes = ['B', 'C'].map(node => {
    const report = nodes?.[node];
    if (!report?.total) return `${node} 无状态${report?.fault ? '（有故障事件）' : ''}`;
    const stale = report.gap || endOfWindow - report.lastAt > maxAgeMs;
    const cap = report.fault || stale ? 5 : 10;
    score += Math.min(cap, Math.round(10 * report.healthy / report.total));
    const flags = [report.fault && '故障', stale && '观察超时'].filter(Boolean);
    return `${node} 稳定 ${report.healthy}/${report.total}${flags.length ? `（${flags.join('、')}）` : ''}`;
  });
  return {score, note: notes.join('，')};
}

export function careDateWindow(now, days) {
  const today = chinaDayIndex(now) * DAY_MS - CHINA_OFFSET_MS;
  return {today, from: today - (days - 1) * DAY_MS};
}

export function careAnalytics(repository, {days = 7, source = 'REAL', now, maxAgeMs}) {
  const {today, from} = careDateWindow(now, days);
  const range = {source, from, through: now};
  const readings = new Map(repository.listDailyCareTelemetry({
    ...range, dateModifier: `+${CHINA_OFFSET_HOURS} hours`, soilMin: SOIL_MIN, soilMax: SOIL_MAX
  }).map(row => [row.day, row]));
  const guardDays = guardHistory(repository, range, maxAgeMs);
  const daily = Array.from({length: days}, (_, index) => {
    const timestamp = from + index * DAY_MS;
    const {key, date, shortDate} = dayLabels(timestamp);
    const sample = readings.get(key);
    const lightAverage = sample?.aLux ?? sample?.bLux ?? 0;
    const light = Math.round(40 * Math.min(1, lightAverage / LIGHT_TARGET_LUX));
    const water = sample?.soilCount ? Math.round(40 * sample.comfortable / sample.soilCount) : 0;
    const guard = dailyGuard(guardDays.get(key), Math.min(now, timestamp + DAY_MS), maxAgeMs);
    const lightNote = sample?.aCount ? `A 光照 ${sample.aCount} 条` :
      sample?.bCount ? `B 参考光照 ${sample.bCount} 条` : '无有效光照样本';
    const waterNote = sample?.soilCount ? `土壤舒适区 ${sample.comfortable}/${sample.soilCount} 条` :
      sample?.soilMissingCount ? '土壤探头待接入' : '无有效土壤湿度样本';
    return {
      date, shortDate, light, water, guard: guard.score, total: light + water + guard.score,
      lux: Math.round(lightAverage), soil: Math.round(sample?.soil ?? 0), note: `${lightNote}；${waterNote}；${guard.note}`
    };
  });
  const total = daily.reduce((sum, day) => sum + day.total, 0);
  return {
    days,
    rangeText: `${dayLabels(from).fullDate} – ${dayLabels(today).fullDate}`,
    formulaNote: '满分 100 = 光照达标(40) + 水分舒适(40) + 守护稳定(20)',
    daily,
    breakdown: BREAKDOWN.map(item => {
      const sum = daily.reduce((points, day) => points + day[item.key], 0);
      return {...item, pct: (total ? 100 * sum / total : 0).toFixed(1) + '%', avg: Math.round(sum / days)};
    })
  };
}
