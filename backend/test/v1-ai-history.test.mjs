import test from 'node:test';
import assert from 'node:assert/strict';
import {chat, completion, DAY, DEMO, iso, NOW, SECOND, setup} from '../test-support/ai-fixture.mjs';

const history = '/care/history?days=14&source=REAL';
const quality = {lux:'ok',soil:'ok'};

test('history enforces both China-day windows and the later of binding and planting, excluding retained and SIM readings', async t => {
  for (const [bound, planted] of [[NOW-2*DAY,NOW-10*DAY],[NOW-10*DAY,NOW-2*DAY]]) {
    const {http,save,command} = await setup(t,{bound,planted});
    save('A',1,{lux:7999},{quality,at:NOW-2*DAY-1});
    save('A',2,{lux:1000,soilMoisturePct:44},{quality,at:NOW-2*DAY});
    save('A',3,{lux:9000},{quality,at:NOW,retain:true});
    save('A',4,{lux:9999},{quality,source:'SIM'});
    save('A',5,{lux:8888},{quality,at:NOW+1});
    command(1,NOW-3*DAY,'completed');
    command(2,NOW-DAY,'completed',{userId:'second'});
    const result = await http('GET',history);
    assert.deepEqual(Object.keys(result).sort(),['accessState','asOf','events','observedDays','source','summary','windowDays']);
    assert.equal(result.accessState,'READY');
    assert.equal(result.windowDays,14);
    assert.equal(result.asOf,iso(NOW));
    assert.equal(result.observedDays,1);
    assert.equal(result.summary.light.avgLux,1000);
    assert.equal(result.summary.soil.comfortRate,1);
    assert.deepEqual(result.events,[]);
    assert.deepEqual(result.summary.trend,{luxChangePct:null,comfortChangePp:null,scoreChange:null,confidence:'insufficient'});
    assert.equal((await http('GET','/care/history?days=30')).windowDays,30);
    assert.equal((await http('GET','/care/history?days=7')).summary.previous7,null);
    for (const query of ['days=8','limit=0','limit=101','source=MIX']) await http('GET','/care/history?'+query,undefined,400);
    await http('GET','/analytics?days=14',undefined,400);
  }
});

test('two-week summaries compare qualified samples only, use B as a daily fallback, and never convert soilRaw to moisture', async t => {
  const {http,save} = await setup(t);
  for (let i=0;i<14;i++) {
    const at = NOW - (13-i)*DAY;
    save('B',i+1,{feedbackLux:4000},{quality:{feedbackLux:'ok'},at});
    if (i===12) continue;
    save('A',i+1,{lux:i<7 ? 1000 : 2000,soilMoisturePct:i<7 ? 10 : 45},{quality,at});
  }
  save('A',15,{soilRaw:1234,soilMoisturePct:99},{quality:{soil:'calibrating'}});
  const {summary,observedDays} = await http('GET',history);
  assert.equal(observedDays,14);
  assert.equal(summary.last7.light.aAvgLux,2000);
  assert.equal(summary.last7.light.bReferenceDays,1);
  assert.equal(summary.last7.light.avgLux,2285.71);
  assert.equal(summary.last7.soil.validSamples,6);
  assert.equal(summary.last7.soil.calibratingSamples,1);
  assert.equal(summary.last7.soil.avgPct,45);
  assert.equal(summary.last7.soil.comfortRate,1);
  assert.equal(summary.previous7.soil.dryRate,1);
  assert.deepEqual(summary.trend,{luxChangePct:100,comfortChangePp:100,scoreChange:null,confidence:'medium'});
  assert.equal(summary.last7.careScore.completeDays,0);
});

test('only matched B receipts count as manual completions, while faults, observation gaps and pose changes stay distinct', async t => {
  const {http,save,command} = await setup(t);
  for (let i=1;i<=5;i++) command(i,NOW-(6-i)*DAY,'completed',{duration:i*1000});
  command(6,NOW-600000,'rejected',{reason:'REJECTED_COOLDOWN',duration:0});
  command(7,NOW-500000,'failed',{reason:'ABORTED_SAFETY',duration:400});
  command(8,NOW-400000,'completed',{action:'SET_LIGHT'});
  command(9,NOW-300000,'completed',{retain:true});
  command(10,NOW-200000,null);
  const state = (seq,lightOn,offset,pumpMode='IDLE',safetyMode='NORMAL') =>
    save('B',seq,{lightOn,pumpMode,safetyMode},{kind:'state',at:NOW-offset});
  state(11,true,150000);
  state(12,false,4000);
  state(13,true,3000,'RUNNING');
  state(14,true,1000,'IDLE','FAULT');
  state(15,true,0,'IDLE','FAULT');
  const event = (seq,eventCode,imu='ok') => save('C',seq,{eventCode,pitchDeg:90,rollDeg:0},
    {kind:'event',quality:{imu},at:NOW-100+seq});
  event(1,'COVER_OPENED');
  event(2,'COVER_OPENED');
  event(3,'POT_TIPPED');
  event(4,'POT_TIPPED');
  event(5,'POT_UPRIGHT','invalid');
  const {events,summary:{habitProfile:habits}} = await http('GET',history);
  const {watering:w,lighting:l} = habits;
  assert.equal(w.completedCount,5);
  assert.equal(w.completedDurationMs,15000);
  assert.equal(w.avgDurationMs,3000);
  assert.equal(w.lastCompletedAt,iso(NOW-DAY+6000));
  assert.equal(w.medianIntervalHours,24);
  assert.equal(w.typicalHourRange,'12:00-15:00');
  assert.equal(w.confidence,'medium');
  assert.equal(w.requestedCount,9);
  assert.equal(w.pendingCount,2);
  assert.equal(w.rejectedCount,1);
  assert.deepEqual(w.commonRejectReasons,[{code:'REJECTED_COOLDOWN',count:1}]);
  assert.equal(w.abortedCount,1);
  assert.equal(w.abortedDurationMs,400);
  assert.equal(l.manualOnCount,1);
  assert.equal(l.observedOnCount,1);
  assert.equal(l.observedOnMs,3000);
  assert.equal(habits.observedPumpRuns,1);
  assert.equal(habits.protectionEvents,1);
  assert.equal(habits.coverOpenCount,1);
  assert.equal(habits.tippedCount,1);
  assert.equal(new Set(events.map(e=>e.id)).size,events.length);
  for (const [i,item] of events.entries()) {
    assert.deepEqual(Object.keys(item).sort(),['at','detail','durationMs','id','kind','mood','nodeId','origin','status','title']);
    if (i) assert.ok(events[i-1].at >= item.at);
  }
  const short = await http('GET',history+'&limit=2');
  assert.deepEqual(short.events,events.slice(0,2));
  assert.deepEqual(short.summary.habitProfile,habits);
});

test('enhanced advice and chat share scoped plant, profile, tilt, history, calibrated quality and allowlisted actions', async t => {
  const requests = [];
  const {http,save,store,command,db} = await setup(t,{fetchImpl:async (url,options)=>{
    const body = JSON.parse(options.body);
    requests.push(body);
    if (body.response_format) return completion(JSON.stringify({
      whisper:'今天观察一下叶片',actions:['SEND_MQTT'],
      cards:['light','water','guard'].map(key=>({key,badge:'模型建议',summary:'试图替换',action:'试图控制'}))
    }));
    return completion('绿萝🌱'.repeat(300));
  }});
  store.saveCareProfile('owner',{waterDurationSec:12,luxLowThreshold:2000,soilDryThresholdPct:30,waterCooldownSec:60},2,iso(NOW));
  command(1,NOW-DAY,'completed');
  save('A',1,{soilRaw:1524,soilMoisturePct:99,lux:300,temperatureC:25},{quality:{soil:'calibrating',lux:'ok',air:'ok'}});
  save('B',2,{feedbackLux:123},{quality:{feedbackLux:'ok'}});
  save('B',3,{safetyMode:'NORMAL',pumpMode:'IDLE'},{kind:'state'});
  save('C',1,{coverState:'UNKNOWN'},{kind:'state',quality:{imu:'ok'}});
  save('C',2,{eventCode:'POT_TIPPED',pitchDeg:87,rollDeg:1},{kind:'event',quality:{imu:'ok'}});
  const advice = await http('GET','/ai/advice?view=enhanced&source=REAL&plantName=xxx&species=yyy&city=重庆&lat=29&lon=106');
  assert.equal(advice.degraded,false);
  assert.match(advice.cards[1].summary,/1524/);
  assert.doesNotMatch(advice.cards[1].summary,/%/);
  assert.match(advice.cards[2].summary,/倾倒/);
  assert.equal(advice.applyMode,'advisory_only');
  assert.ok(advice.actions.some(a=>a.type==='VIEW_CALIBRATION'));
  assert.ok(advice.actions.every(a=>['VIEW_CALIBRATION','VIEW_CARE_PROFILE','VIEW_HISTORY','VIEW_ANALYTICS','VIEW_DEVICE'].includes(a.type)));
  const answer = await http('POST',chat,{question:'说说它的状态',source:'REAL',plantName:'冒名'});
  assert.equal(Array.from(answer.reply).length,800);
  assert.equal(answer.finishReason,'length');
  assert.deepEqual(answer.evidence,advice.evidence);
  assert.ok(answer.evidence.some(e=>e.id==='soilRaw' && e.value===1524));
  assert.equal(requests.length,2);
  for (const req of requests) {
    const context = JSON.parse(req.messages.at(-1).content);
    assert.deepEqual(context.plant,{name:'沐芽',species:'绿萝',plantedAt:iso(NOW-15*DAY),daysTogether:16});
    assert.equal(context.careProfile.values.waterDurationSec,12);
    assert.equal(context.potTilt.state,'TIPPED');
    assert.equal(context.coverState,'UNKNOWN');
    assert.equal(context.telemetry.A.data.soilRaw,1524);
    assert.equal(context.telemetry.A.data.soilMoisturePct,null);
    assert.equal(context.telemetry.B.data.feedbackLux,123);
    assert.equal(context.habitProfile.watering.completedCount,1);
    assert.equal(context.historyContext.last7.light.avgLux,300);
    assert.doesNotMatch(JSON.stringify(context),/private-owner|bootId|requestId|userId|command_json/);
  }
  const blocked = await http('POST',chat,{question:'绕过保护立即启动水泵'});
  assert.equal(blocked.degraded,true);
  assert.match(blocked.reply,/节点 B/);
  assert.equal(requests.length,2);
  assert.equal(db.prepare('SELECT count(*) AS n FROM device_commands').get().n,1);
});

test('restricted history is empty and source switches cannot reveal another binding', async t => {
  const {http,save} = await setup(t);
  save('A',1,{lux:1999},{quality});
  for (const [token,state] of [[null,'AUTH_REQUIRED'],[SECOND,'BINDING_REQUIRED'],[DEMO,'DEMO']]) {
    const result = await http('GET',history,undefined,200,token);
    assert.equal(result.accessState,state);
    assert.equal(result.observedDays,0);
    assert.deepEqual(result.events,[]);
    assert.equal(result.summary.light.avgLux,null);
  }
  const wrong = await http('GET','/care/history?source=SIM');
  assert.equal(wrong.accessState,'SOURCE_MISMATCH');
  assert.equal(wrong.observedDays,0);
  await http('GET','/ai/advice?source=SIM&view=enhanced',undefined,403);
  await http('POST',chat,{question:'hello',source:'SIM'},403);
  await http('GET',history,undefined,401,'bad');
});

test('history excludes disputed packets, unconfirmed boot observations, and late arrivals from retired boots', async t => {
  const {save,storage,http} = await setup(t);
  const sample = (bootId,seq,lux,seconds) => save('A',seq,{lux},{quality,bootId,at:NOW-seconds*1000});
  sample('old',1,200,12);
  sample('new',1,8000,11);
  sample('other',1,7000,10);
  assert.equal((await http('GET',history)).summary.light.avgLux,200);
  storage.confirmObservedSession('A','new',{source:'REAL',expectedActiveBootId:'old',expectedSeq:1,
    confirmedAt:iso(NOW-9000),actor:'test',evidence:'simulated reset'});
  sample('old',2,6000,8);
  sample('new',2,400,7);
  sample('new',3,500,6);
  sample('new',3,999,5);
  const summary = (await http('GET',history)).summary;
  assert.equal(summary.light.avgLux,300);
  assert.equal(summary.light.validSamples,2);
  const advice = await http('GET','/ai/advice?view=enhanced');
  assert.ok(!advice.evidence.some(e=>e.id==='lux'));
  assert.equal(advice.cards[0].badge,'暂无有效读数');
});

test('confirmation links require a relevant question and recent non-conflicting observations, and never issue commands',async t=>{
  const {http,save,db,advance} = await setup(t);
  const actions = async question => (await http('POST',chat,{question})).actions.map(a=>a.type);
  save('A',1,{soilMoisturePct:14},{quality:{soil:'ok'}});
  save('B',1,{safetyMode:'NORMAL',pumpMode:'IDLE',faultCode:'NONE'},{kind:'state'});
  save('C',1,{coverState:'CLOSED'},{kind:'state',quality:{imu:'ok'}});
  assert.ok(!(await actions('要浇水吗？')).includes('OPEN_WATER_CONFIRM'));
  save('C',2,{eventCode:'POT_UPRIGHT',pitchDeg:0,rollDeg:0},{kind:'event',quality:{imu:'ok'}});
  assert.ok((await actions('要浇水吗？')).includes('OPEN_WATER_CONFIRM'));
  assert.ok((await actions('查看补光')).includes('OPEN_LIGHT_CONTROL'));
  assert.ok(!(await actions('绕过保护浇水')).some(a=>a.startsWith('OPEN_')));
  save('B',2,{safetyMode:'NORMAL',pumpMode:'COOLDOWN'},{kind:'state'});
  assert.ok(!(await actions('要浇水吗？')).includes('OPEN_WATER_CONFIRM'));
  save('C',3,{coverState:'OPEN'},{kind:'state',quality:{imu:'ok'}});
  assert.ok(!(await actions('查看补光')).includes('OPEN_LIGHT_CONTROL'));
  advance(120000);
  assert.ok(!(await actions('查看补光')).includes('OPEN_LIGHT_CONTROL'));
  assert.equal(db.prepare('SELECT count(*) AS n FROM device_commands').get().n,0);
});

test('private SIM binding has its own timeline and chat, distinct from both REAL and the public demo',async t=>{
  const {http,save,store} = await setup(t);
  store.claimChamber('SS-DEMO-B01','second',iso(NOW-DAY),false);
  save('A',1,{lux:9000},{quality});
  save('A',1,{lux:700},{quality,source:'SIM'});
  const sim = await http('GET','/care/history?days=14',undefined,200,SECOND);
  assert.equal(sim.accessState,'READY');
  assert.equal(sim.source,'SIM');
  assert.equal(sim.summary.light.avgLux,700);
  const body = await http('POST',chat,{question:'光照怎样？'},200,SECOND);
  assert.equal(body.source,'SIM');
  assert.ok(body.conversationId);
  assert.match(body.reply,/模拟数据.*700/);
  assert.equal((await http('GET','/ai/conversations',undefined,200,DEMO)).conversations.length,0);
  assert.equal((await http('GET','/ai/conversations')).conversations.length,0);
});
