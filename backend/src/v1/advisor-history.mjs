import {CHINA_OFFSET_MS, DAY_MS, chinaDayIndex} from '../china-calendar.mjs';
import {careRows} from '../storage/care-history.mjs';
import {careDateWindow, dailyGuard, recordGuard} from './analytics.mjs';
import {hasStateFault, LIGHT_TARGET_LUX} from './care-rules.mjs';

const iso = ms => new Date(ms).toISOString();
const dateKey = ms => iso(ms + CHINA_OFFSET_MS).slice(0, 10);
const rounded = n => Math.round(n * 100) / 100;
const mean = (sum, count) => count ? rounded(sum / count) : null;
const sum = (list, field) => list.reduce((s, d) => s + (d[field] ?? 0), 0);
const confidence = days => days < 3 ? 'insufficient' : days < 5 ? 'low' : 'medium';
const reasons = {
  REJECTED_COOLDOWN: '水泵冷却中', ABORTED_SAFETY: '安全保护中止',
  REJECTED_POT_UNCONFIRMED: '直立状态待确认', ABORTED_POT_UNCONFIRMED: '姿态确认失效',
  REJECTED_POT_TIPPED: '花盆倾倒', REJECTED_MAINT_OPEN: '开盖保护',
  REJECTED_STOP_LATCHED: '急停锁定', REJECTED_BUSY: '水泵忙碌', REJECTED_FAULT: '设备故障'
};
const deviceEvents = {
  COVER_OPENED: ['cover','open','舱盖打开'], COVER_CLOSED: ['cover','closed','舱盖闭合'],
  POT_TIPPED: ['tilt','tipped','花盆倾倒'], POT_UPRIGHT: ['tilt','upright','花盆直立'],
  FAULT: ['alert','fault','设备故障'], FAULT_RAISED: ['alert','fault','设备故障'],
  FAULT_DETECTED: ['alert','fault','设备故障']
};

function summarize(days, now, maxAgeMs) {
  const soilCount = sum(days, 'soilCount');
  const comfortable = sum(days, 'comfortable');
  const dry = sum(days, 'dry');
  const aDays = days.filter(d => d.aCount);
  const referenceDays = days.filter(d => !d.aCount && d.bCount);
  const scores = [];
  for (const d of days) {
    if (!d.observed) continue;
    const lux = d.aCount ? d.aSum / d.aCount : d.bCount ? d.bSum / d.bCount : 0;
    const light = Math.round(40 * Math.min(1, lux / LIGHT_TARGET_LUX));
    const water = d.soilCount ? Math.round(40 * d.comfortable / d.soilCount) : 0;
    const {score: guard} = dailyGuard(d.guard, Math.min(now, d.end), maxAgeMs);
    scores.push({light, water, guard, total: light + water + guard});
  }
  const aCount = sum(aDays, 'aCount');
  const bCount = sum(referenceDays, 'bCount');
  const score = field => mean(sum(scores, field), scores.length);
  return {
    windowDays: days.length, observedDays: scores.length,
    light: {
      avgLux: mean(sum(aDays, 'aSum') + sum(referenceDays, 'bSum'), aCount + bCount),
      aAvgLux: mean(sum(aDays, 'aSum'), aCount), validSamples: aCount + bCount,
      aDays: aDays.length, bReferenceDays: referenceDays.length, targetLux: LIGHT_TARGET_LUX
    },
    soil: {
      avgPct: mean(sum(days, 'soilSum'), soilCount), validSamples: soilCount,
      validDays: days.filter(d => d.soilCount).length, calibratingSamples: sum(days, 'calibrating'),
      comfortRate: mean(comfortable, soilCount), dryRate: mean(dry, soilCount),
      wetRate: mean(soilCount - dry - comfortable, soilCount)
    },
    careScore: {avg: score('total'), light: score('light'), water: score('water'), guard: score('guard'),
      formula: 'v1', completeDays: days.filter(d => (d.aCount || d.bCount) && d.soilCount && d.guard.B?.total && d.guard.C?.total).length}
  };
}

function compare(a, b) {
  const light = Math.min(a.light.aDays, b.light.aDays);
  const water = Math.min(a.soil.validDays, b.soil.validDays);
  const scores = Math.min(a.careScore.completeDays, b.careScore.completeDays);
  const luxChangePct = light >= 3 && b.light.aAvgLux > 0 ?
    rounded(100 * (a.light.aAvgLux / b.light.aAvgLux - 1)) : null;
  const comfortChangePp = water >= 3 ? rounded(100 * (a.soil.comfortRate - b.soil.comfortRate)) : null;
  const scoreChange = scores >= 3 && a.careScore.completeDays === a.observedDays &&
    b.careScore.completeDays === b.observedDays ? rounded(a.careScore.avg - b.careScore.avg) : null;
  return {luxChangePct, comfortChangePp, scoreChange,
    confidence: [luxChangePct, comfortChangePp, scoreChange].every(n => n === null) ? 'insufficient' :
      confidence(Math.max(light, water, scores))};
}

function operations(rows, add) {
  const watering = {requestedCount: 0, completedCount: 0, rejectedCount: 0, abortedCount: 0, pendingCount: 0,
    failedCount: 0, completedDurationMs: 0, abortedDurationMs: 0, lastCompletedAt: null};
  const rejects = new Map();
  const days = new Map();
  const hours = new Map();
  const lighting = {manualOnCount: 0, manualOffCount: 0, observedOnCount: 0, observedOnMs: 0};
  let measured = 0;
  for (const row of rows.commands) {
    const {id, origin, reason, action, at} = row;
    const status = row.confirmed || row.status === 'failed' ? row.status : 'pending';
    const durationMs = row.confirmed && action === 'WATER_ONCE' ? row.durationMs : null;
    const water = action === 'WATER_ONCE';
    const light = action === 'SET_LIGHT';
    if (water) {
      watering.requestedCount++;
      if (status === 'completed') {
        watering.completedCount++;
        if (!watering.lastCompletedAt || row.ackedAt > watering.lastCompletedAt) watering.lastCompletedAt = row.ackedAt;
        if (durationMs != null) {
          watering.completedDurationMs += durationMs;
          measured++;
        }
        const ms = Date.parse(at);
        const day = chinaDayIndex(ms);
        if (!days.has(day)) {
          // Several trials in one day must not manufacture a regular watering schedule.
          days.set(day, ms);
          const block = Math.floor(new Date(ms + CHINA_OFFSET_MS).getUTCHours()/3) * 3;
          hours.set(block, (hours.get(block) ?? 0) + 1);
        }
      } else if (status === 'rejected') {
        watering.rejectedCount++;
        const code = /^[A-Z0-9_]{1,64}$/.test(reason) ? reason : 'OTHER';
        rejects.set(code, (rejects.get(code) ?? 0) + 1);
      } else if (status === 'failed') {
        if (durationMs > 0) {
          watering.abortedCount++;
          watering.abortedDurationMs += durationMs;
        } else watering.failedCount++;
      } else watering.pendingCount++;
    } else if (light && status === 'completed') {
      if (row.lightOn === 1) lighting.manualOnCount++;
      if (row.lightOn === 0) lighting.manualOffCount++;
    }
    const operation = water ? '浇水' : light ? (row.lightOn ? '开启补光' : '关闭补光') : '急停';
    const label = {completed: '完成', rejected: '被拒绝', failed: durationMs > 0 ? '中止' : '失败',
      running: '执行中', accepted: '已受理', pending: '待确认'}[status];
    const detail = row.confirmed ? (reasons[reason] ?? '节点 B 已返回回执') +
      (durationMs > 0 ? `，报告运行 ${durationMs / 1000} 秒` : '') : '暂无有效执行回执';
    add({id: 'cmd-' + id, kind: water ? 'watering' : light ? 'lighting' : 'protection', at,
      status, origin, durationMs, title: operation + label, detail, nodeId:'B',
      mood: status === 'completed' && (water || light) ? 'happy' : 'maint'});
  }
  const times = [...days.values()];
  const intervals = times.slice(1).map((t, i) => (t-times[i])/3600000).sort((a,b) => a-b);
  const middle = Math.floor(intervals.length / 2);
  const [hour, frequency] = [...hours].sort((a,b) => b[1]-a[1])[0] ?? [];
  Object.assign(watering, {
    distinctDays: days.size, confidence: confidence(days.size),
    avgDurationMs: mean(watering.completedDurationMs, measured),
    medianIntervalHours: days.size < 3 ? null : rounded((intervals[middle] + intervals[Math.floor((intervals.length-1)/2)])/2),
    typicalHourRange: days.size >= 5 && frequency/days.size >= 0.6 ? String(hour).padStart(2,'0') + ':00-' + String(hour+3).padStart(2,'0') + ':00' : null,
    commonRejectReasons: [...rejects].map(([code,count]) => ({code,count})).sort((a,b) => b.count-a.count).slice(0,5)
  });
  return {watering, lighting, observedPumpRuns: 0, protectionEvents: 0, coverOpenCount: 0, tippedCount: 0};
}

function observeStates(rows, getDay, habits, add, maxAgeMs) {
  for (const node of ['B','C']) {
    let last;
    for (const row of rows.states(node)) {
      const time = Date.parse(row.at);
      const {data, quality} = JSON.parse(row.payload);
      const day = getDay(time);
      day.observed = true;
      recordGuard(day.guard, node, time, maxAgeMs, {data, quality});
      if (last?.boot === row.boot && row.seq <= last.seq) continue;
      const adjacent = last?.boot === row.boot && time - last.time <= maxAgeMs;
      const prev = adjacent ? last.data : null;
      const event = {id:'state-' + row.id, at:row.at, origin:'STATE', nodeId:node, durationMs:null, mood:'maint'};
      if (node === 'B' && prev) {
        if (prev.lightOn === true && data.lightOn === true) habits.lighting.observedOnMs += time - last.time;
        if (prev.lightOn === false && data.lightOn === true) habits.lighting.observedOnCount++;
        if (typeof prev.lightOn === 'boolean' && typeof data.lightOn === 'boolean' && prev.lightOn !== data.lightOn) {
          add({...event, id:event.id+'-light', kind:'lighting', status:data.lightOn ? 'on' : 'off', mood:'happy',
            title:data.lightOn ? '观测到补光开启' : '观测到补光关闭', detail:'B 板状态变化，未推断操作来源'});
        }
        if (prev.pumpMode && prev.pumpMode !== 'RUNNING' && data.pumpMode === 'RUNNING') {
          habits.observedPumpRuns++;
          add({...event, id:event.id+'-pump', kind:'pump', status:'running', title:'观测到水泵运行',
            detail:'B 板运行状态，可能与手动请求重合'});
        }
      }
      const protectedState = hasStateFault(data) || data.safetyMode === 'MAINT';
      if (protectedState && (!last || last.boot !== row.boot ||
          last.data.faultCode !== data.faultCode || last.data.safetyMode !== data.safetyMode)) {
        habits.protectionEvents++;
        add({...event, kind:'protection', status:data.safetyMode === 'FAULT' ? 'fault' : 'protected',
          title:node+' 板保护状态', detail: /^[A-Z0-9_]{1,64}$/.test(data.faultCode) && data.faultCode !== 'NONE' ?
            data.faultCode : '维护或故障状态上报'});
      }
      last = {time, boot:row.boot, seq:row.seq, data};
    }
  }
  habits.lighting.observedOnMinutes = rounded(habits.lighting.observedOnMs/60000);
}

function observeEvents(rows, getDay, habits, add) {
  for (const node of ['A','B','C']) {
    const last = new Map();
    for (const row of rows.events(node)) {
      const {data,quality} = JSON.parse(row.payload);
      const info = Object.hasOwn(deviceEvents, row.code) ? deviceEvents[row.code] :
        hasStateFault(data) ? deviceEvents.FAULT : null;
      if (!info) continue;
      const [kind,status,title] = info;
      if (kind !== 'alert' && (node !== 'C' || quality?.imu !== 'ok')) continue;
      if (kind === 'tilt' && !(Number.isFinite(data.pitchDeg) && Number.isFinite(data.rollDeg))) continue;
      const day = getDay(Date.parse(row.at));
      day.observed = true;
      if (kind === 'alert') recordGuard(day.guard, node, 0, 0, null);
      const prior = last.get(kind);
      if (prior?.boot === row.boot && row.seq <= prior.seq) continue;
      last.set(kind, {boot:row.boot, seq:row.seq, status});
      if (kind !== 'alert' && prior?.status === status) continue;
      if (status === 'tipped') habits.tippedCount++;
      if (status === 'open') habits.coverOpenCount++;
      if (kind === 'alert') habits.protectionEvents++;
      add({id:'evt-' + row.id, kind, at:row.at, status, origin:'EVENT', durationMs:null, title,
        detail:node+' 板事件上报', nodeId:node, mood:['closed','upright'].includes(status) ? 'happy' : 'maint'});
    }
  }
}

export function careHistory(repository, {scope, source, now, days=14, limit=30, maxAgeMs, accessState}) {
  const {from} = careDateWindow(now, days);
  const asOf = iso(now);
  const daily = Array.from({length:days}, (_,i) => ({end:from+(i+1)*DAY_MS, guard:{}, observed:false}));
  const byDate = new Map(daily.map(day => [dateKey(day.end-1),day]));
  const getDay = ms => daily[Math.floor((ms-from)/DAY_MS)];
  const events = [];
  function add(event) {
    // Keep only the latest bounded timeline, even if there are many transitions in the window.
    events.push(event);
    if (events.length > limit*2) {
      events.sort(newest);
      events.length = limit;
    }
  }
  function newest(a,b) { return b.at.localeCompare(a.at) || b.id.localeCompare(a.id); }
  const rows = scope ? careRows(repository.database, scope, iso(Math.max(from, scope.start)), asOf) :
    {commands:[], readings:[], reference:[], states:()=>[], events:()=>[]};
  for (const row of [...rows.readings, ...rows.reference]) {
    const day = byDate.get(row.day);
    Object.assign(day, row);
    day.observed ||= Boolean(row.aCount || row.bCount || row.soilCount || row.calibrating);
  }
  const habits = operations(rows, add);
  observeStates(rows, getDay, habits, add, maxAgeMs);
  observeEvents(rows, getDay, habits, add);
  const totals = summarize(daily, now, maxAgeMs);
  const last7 = summarize(daily.slice(-7), now, maxAgeMs);
  const previous7 = days >= 14 ? summarize(daily.slice(-14,-7), now, maxAgeMs) : null;
  const trend = previous7 ? compare(last7, previous7) : null;
  return {accessState, source, windowDays:days, observedDays:totals.observedDays, asOf,
    events:events.sort(newest).slice(0,limit),
    summary:{...totals, last7, previous7, trend, habitProfile:{windowDays:days, ...habits}}};
}
