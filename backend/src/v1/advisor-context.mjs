import {liveContext} from './advisor.mjs';
import {currentObservationFilter} from '../storage/care-history.mjs';
import {careHistory} from './advisor-history.mjs';
import {hasStateFault} from './care-rules.mjs';
import {profileSnapshot} from './care-profile.mjs';
import {RequestError} from './request-error.mjs';

export function advisorAccess({auth, chambers, store, memory}, request, requestedSource) {
  const authorization = request.headers.authorization;
  const session = auth.session(authorization);
  if (authorization && !session) throw new RequestError(401, 'AUTH_REQUIRED', '登录已失效，请重新登录');
  const demo = session?.user.isDemo || session?.authMethod === 'DEMO' || session?.user.id === 'sproutsync-demo';
  const userId = demo ? null : session?.user.id ?? null;
  const {chamber, plant} = userId ? chambers.current(userId) : {};
  const source = requestedSource ?? chamber?.source ?? (demo ? 'SIM' : 'REAL');
  const start = Math.max(Date.parse(chamber?.boundAt), plant ? Date.parse(plant.plantedAt) : 0);
  const accessState = demo ? 'DEMO' : !userId ? 'AUTH_REQUIRED' :
    !chamber || !Number.isFinite(start) ? 'BINDING_REQUIRED' :
    source !== chamber.source ? 'SOURCE_MISMATCH' : 'READY';
  const scope = accessState === 'READY' ? {userId, source, chamberId:chamber.id,
    bindingRevision:chamber.bindingRevision, plantStartedAt:plant?.plantedAt ?? '', start} : null;
  const {values, applyMode} = profileSnapshot(userId ? store.getCareProfile(userId) : null);
  return {accessState, source, scope, plant, careProfile:{values, applyMode}, preferences:memory.preferences(scope?.userId)};
}

export function requireScope(access) {
  if (!access.scope) {
    throw new RequestError(access.accessState === 'AUTH_REQUIRED' ? 401 : 403, access.accessState,
      '请使用已绑定当前来源养成舱的个人账号');
  }
  return access.scope;
}

export function historyFor({repository, config}, access, now, options = {}) {
  return careHistory(repository, {...options, ...access, now, maxAgeMs:config.observationMaxAgeMs});
}

// Only pass projected facts to the model. Keep session keys, MQTT metadata and message IDs on the server.
export function advisorContext(deps, access, input, now) {
  const {repository, config, memory} = deps;
  const {scope, source, preferences, careProfile} = access;
  const maxAgeMs = config.observationMaxAgeMs;
  const live = scope ? liveContext(repository, source, now, maxAgeMs, scope.start) :
    {source, telemetry:{A:null,B:null,C:null}, state:{B:null,C:null}, coverState:'UNKNOWN'};
  if (scope) {
    const trusted = currentObservationFilter(repository.database,source);
    for (const group of [live.telemetry, live.state]) {
      for (const [node,row] of Object.entries(group)) {
        if (!trusted(node,row)) {
          group[node] = null;
          continue;
        }
        delete row.bootId;
        delete row.seq;
      }
    }
    live.coverState = live.state.C?.data.coverState ?? 'UNKNOWN';
  }
  const tilt = scope && repository.getPotTiltState({source, now, maxAgeMs});
  const potTilt = tilt && Date.parse(tilt.observedAt) >= scope.start ?
    {state:tilt.state, observedAt:tilt.observedAt} : {state:'UNKNOWN', observedAt:null};
  const plant = {
    name: access.plant?.plantName ?? (input.plantName?.trim() || null),
    species: access.plant?.species ?? (input.species?.trim() || null),
    plantedAt: access.plant?.plantedAt ?? null, daysTogether: access.plant?.daysTogether ?? null
  };
  const {observedDays, summary, events, asOf} = historyFor(deps, access, now, {limit:6});
  const {last7, previous7, trend, habitProfile} = summary;
  const historyContext = {observedDays, last7, previous7, trend,
    recentEvents:events.map(({kind, at, status, origin, durationMs, title, detail}) =>
      ({kind, at, status, origin, durationMs, title, detail}))};
  const memories = scope && preferences.memoryEnabled ? memory.memories(scope)
    .filter(m => m.status === 'active').map(({memoryKey, content}) => ({memoryKey, content})) : [];
  return {...live, asOf, accessState:access.accessState, plant, careProfile, potTilt, historyContext, habitProfile, memories};
}

const navigation = {
  VIEW_HISTORY:['查看养护记录','history'], VIEW_ANALYTICS:['查看养护趋势','analytics'],
  VIEW_DEVICE:['查看设备状态','device'], VIEW_CALIBRATION:['查看土壤标定','calibration'],
  VIEW_CARE_PROFILE:['查看养护规则','careProfile'], OPEN_WATER_CONFIRM:['查看浇水确认','waterConfirm'],
  OPEN_LIGHT_CONTROL:['查看补光设置','lightControl']
};

function actionsFor(context, question, calibrating) {
  if (context.accessState !== 'READY') return [];
  const types = new Set();
  if (calibrating) types.add('VIEW_CALIBRATION');
  const executor = context.state.B?.data;
  // A link only opens existing UI. No URL, duration, command or device authority comes from the model.
  const normal = context.source === 'REAL' && executor?.safetyMode === 'NORMAL' && !hasStateFault(executor)
    && context.coverState === 'CLOSED' && context.potTilt.state === 'UPRIGHT';
  if (normal && /浇水|补水/.test(question) && executor.pumpMode === 'IDLE' &&
      context.telemetry.A?.data.soilMoisturePct != null &&
      context.telemetry.A.data.soilMoisturePct < context.careProfile.values.soilDryThresholdPct) {
    types.add('OPEN_WATER_CONFIRM');
  }
  if (normal && /补光|开灯|关灯/.test(question)) types.add('OPEN_LIGHT_CONTROL');
  if (/规则|偏好|冷却|时长/.test(question)) types.add('VIEW_CARE_PROFILE');
  if (!normal || /设备|姿态|保护|舱盖/.test(question)) types.add('VIEW_DEVICE');
  types.add('VIEW_HISTORY');
  types.add('VIEW_ANALYTICS');
  return [...types].slice(0,3).map(type => {
    const [label, target] = navigation[type];
    return {type, label, target};
  });
}

export function grounding(context, question = '') {
  const {asOf, source, plant, historyContext, habitProfile, telemetry:{A, B}, state, potTilt, memories} = context;
  const evidence = [];
  function fact(id, kind, title, value, unit, detail, extra = {}) {
    evidence.push({id, kind, title, value, unit, summary:detail, source, asOf, ...extra});
  }
  if (plant.plantedAt) fact('plant','plant','植物档案',plant.daysTogether,'天',
    `${plant.name} · ${plant.species} · 已陪伴 ${plant.daysTogether} 天`);
  if (A?.data.lux != null) fact('lux','telemetry','舱内光照',A.data.lux,'lx','A 节点观测',
    {nodeId:'A', observedAt:A.receivedAt});
  if (B?.data.feedbackLux != null) fact('feedbackLux','telemetry','参考光照',B.data.feedbackLux,'lx',
    'B 节点参考值',{nodeId:'B', observedAt:B.receivedAt});
  const calibrating = A?.quality.soil === 'calibrating' && A.data.soilRaw != null;
  if (calibrating) fact('soilRaw','telemetry','土壤探头待标定',A.data.soilRaw,null,
    '已连接，仅有原始值，暂不能推算百分比',{nodeId:'A',quality:'calibrating',observedAt:A.receivedAt});
  if (A?.data.soilMoisturePct != null) fact('soil','telemetry','土壤湿度',A.data.soilMoisturePct,'%',
    'A 节点观测',{nodeId:'A',quality:'ok',observedAt:A.receivedAt});
  if (state.B?.observedFresh) fact('executor','state','执行节点',state.B.data.safetyMode ?? 'UNKNOWN',null,
    `水泵 ${state.B.data.pumpMode ?? 'UNKNOWN'} · 本地保护优先`,{nodeId:'B',observedAt:state.B.receivedAt});
  if (potTilt.observedAt || state.C?.observedFresh) fact('pose','state','花盆姿态',potTilt.state,null,
    `姿态 ${potTilt.state} · 舱盖 ${context.coverState}`,{nodeId:'C',observedAt:potTilt.observedAt ?? state.C.receivedAt});
  const {last7, observedDays, trend, recentEvents} = historyContext;
  const week = {windowDays:7, observedDays:last7.observedDays};
  if (last7.light.avgLux != null) fact('weekLight','history','近 7 天平均照度',last7.light.avgLux,'lx',
    `含 ${last7.light.bReferenceDays} 天 B 参考值`,
    {...week,sampleCount:last7.light.validSamples});
  if (last7.soil.comfortRate != null) fact('weekSoil','history','近 7 天土壤舒适率',
    Math.round(last7.soil.comfortRate*100),'%','按 30%–70% 统计',
    {...week,sampleCount:last7.soil.validSamples});
  if (last7.observedDays) fact('weekScore','history','近 7 天养护均分',last7.careScore.avg,'分',
    `观测 ${last7.observedDays} 天，完整 ${last7.careScore.completeDays} 天`,week);
  if (trend.luxChangePct != null) fact('luxTrend','trend','与前 7 天相比',trend.luxChangePct,'%',
    '仅比较 A 节点的有效照度',{windowDays:14,observedDays});
  const water = habitProfile.watering;
  if (water.requestedCount) fact('watering','habit','近 14 天浇水请求',water.requestedCount,'次',
    '按 B 节点回执统计',{windowDays:14,observedDays,confidence:water.confidence,
      completed:water.completedCount, rejected:water.rejectedCount});
  const light = habitProfile.lighting;
  if (light.manualOnCount || light.observedOnMs) fact('lighting','habit','近 14 天补光观测',
    light.observedOnMinutes,'分钟',`确认手动开灯 ${light.manualOnCount} 次，观测可能不完整`,{windowDays:14,observedDays});
  if (recentEvents.length) {
    const e = recentEvents[0];
    fact('recent','event',e.title,e.status,null,e.detail,{observedAt:e.at});
  }
  if (context.accessState === 'READY') fact('profile','profile','浇水时长偏好',context.careProfile.values.waterDurationSec,
    '秒','仅作建议，设备由节点 B 本地裁决');
  if (memories.length) fact('memory','memory','已启用记忆',memories.length,'条','仅使用已确认的偏好');
  return {source, asOf, applyMode:context.careProfile.applyMode, evidence, actions:actionsFor(context, question, calibrating)};
}

// Match explicit first-person statements only. Store a fixed, narrow fact, never the full prompt.
export function memoryCandidate(question) {
  for (const clause of question.split(/[，,。！!；;\n]/)) {
    const text = clause.trim().replace(/^(请)?(帮我)?记住(一下)?[：: ]*/, '');
    if (/[?？]|不想|不要|别记|忘记|假如|如果|可能|能否|是不是|是否|吗|不喜欢/.test(text)) continue;
    if (/^我(每个|一般|通常|平时)?周末(一般|通常|常常|经常|都|会)?(不在(家|宿舍|学校)|回家|外出)$/.test(text)) {
      return {memoryKey:'weekend_away', content:text};
    }
    const water = /^我(?:平时|一般|通常|经常|更)?(?:习惯|喜欢|偏好)?(?:在)?(早晨|清晨|早上|上午|中午|下午|傍晚|晚上|夜间)(?:给.{1,10})?浇水$/.exec(text);
    if (water) return {memoryKey:'watering_time',content:`我通常在${water[1]}浇水`};
    const place = /^我(?:的)?[^不否？?]{0,15}(?:摆在|放在|养在)(?:宿舍的?|家里的?)?(阳台|窗边|窗台|书桌|室内|客厅|办公室|北阳台|南阳台)(?:上)?$/.exec(text);
    if (place) return {memoryKey:'plant_location',content:`植物放在${place[1]}`};
    if (/^我(更)?(偏好|喜欢|希望)(简短|简洁|精简)(一点)?的?(建议|回答|回复)$/.test(text)) {
      return {memoryKey:'concise',content:'我偏好简短的建议'};
    }
  }
  return null;
}
