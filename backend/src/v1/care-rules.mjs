export const SOIL_MIN = 30;
export const SOIL_MAX = 70;
export const LIGHT_TARGET_LUX = 3000;

export const ADVICE_CARDS = [
  {key: 'light', icon: 'sun', tone: 'amber', title: '光照与补光评估'},
  {key: 'water', icon: 'drop', tone: 'sky', title: '水分与浇水节奏'},
  {key: 'guard', icon: 'shield', tone: 'peach', title: '养成舱安全守护'}
];

export function hasStateFault({safetyMode, faultCode}) {
  const code = faultCode?.trim().toUpperCase();
  return safetyMode === 'FAULT' || Boolean(code && code !== 'NONE');
}

function lightAdvice({A, B}, targetLux = LIGHT_TARGET_LUX) {
  const lux = A?.data.lux ?? B?.data.feedbackLux;
  if (lux == null) {
    return {badge: '暂无有效读数', summary: '当前没有可靠的光照样本。', action: '检查 A 或 B 节点的光照上报。'};
  }
  const reference = A?.data.lux != null ? 'A 节点采集' : 'B 节点参考';
  const low = lux < targetLux;
  return {
    badge: `${Math.round(lux)} lx · ${low ? '偏柔和' : '达到光照参考值'}`,
    summary: `${reference}照度约 ${Math.round(lux)} lx。`,
    action: low ? '可观察叶片状态，再考虑增加散射光。' : '继续观察一天内的光照变化与叶片状态。'
  };
}

function waterAdvice(A, dryThreshold = SOIL_MIN) {
  const soil = A?.data.soilMoisturePct;
  if (soil == null) {
    if (A?.quality.soil === 'calibrating' && A.data.soilRaw != null) {
      return {badge: '探头待标定', summary: `探头已连接，原始值 ${A.data.soilRaw}，尚未完成标定。`,
        action: '先完成干湿标定，暂不能用原始值推算湿度或决定浇水。'};
    }
    const missing = A?.quality.soil === 'not_installed';
    return {
      badge: missing ? '探头待接入' : '暂无有效读数',
      summary: missing ? '节点 A 上报土壤探头未接入。' : '当前没有可靠的土壤湿度读数。',
      action: '先观察盆土湿度和排水情况，水泵须遵守节点 B 的本地保护。'
    };
  }
  const status = soil < dryThreshold ? '偏干' : soil > SOIL_MAX ? '偏湿' : '舒适';
  return {
    badge: `${Math.round(soil)}% · ${status}`,
    summary: `当前有效土壤湿度约 ${Math.round(soil)}%，参考舒适区为 ${dryThreshold}%–${SOIL_MAX}%。`,
    action: soil < dryThreshold ? '先查看盆土和排水，再按节点 B 的本地保护条件评估补水。' : '暂缓额外补水，继续观察盆土。'
  };
}

function guardAdvice({state, coverState, potTilt}) {
  const executor = state.B?.observedFresh ? state.B.data : {};
  const action = '等待节点 B 本地保护判定；开盖、冷却或故障期间遵守本地限制。';
  if (hasStateFault(executor)) return {badge: '故障上报', summary: '节点 B 上报故障，请现场检查。', action};
  if (potTilt?.state === 'TIPPED') return {badge: '花盆倾倒', summary: '节点 C 报告倾倒，请现场扶正并检查。', action};
  if (coverState === 'OPEN' || executor.safetyMode === 'MAINT') {
    return {badge: '维护期间', summary: '收到开盖或维护状态上报。', action};
  }
  if (executor.pumpMode === 'COOLDOWN') return {badge: '水泵冷却中', summary: '节点 B 上报冷却状态。', action};
  if (coverState === 'UNKNOWN' || executor.safetyMode !== 'NORMAL') {
    return {badge: '等待确认', summary: '舱盖或节点 B 的当前状态缺乏有效观测。', action};
  }
  return {badge: '收到合盖上报', summary: '收到合盖与节点 B 正常状态的近期上报。', action};
}

export function localAdvice(context) {
  const {luxLowThreshold, soilDryThresholdPct} = context.careProfile?.values ?? {};
  const readings = [lightAdvice(context.telemetry, luxLowThreshold),
    waterAdvice(context.telemetry.A, soilDryThresholdPct), guardAdvice(context)];
  const cards = ADVICE_CARDS.map((card, index) => ({...card, ...readings[index]}));
  const mode = context.source === 'SIM' ? '模拟观测' : '近期观测';
  return {
    whisper: `${mode} · 光照${cards[0].badge}，水分${cards[1].badge}，守护${cards[2].badge}。`,
    cards, model: 'local-rules', degraded: true
  };
}

export function localChat(question, context) {
  const [light, water, guard] = localAdvice(context).cards;
  const mode = context.source === 'SIM' ? '根据模拟数据，' : '';
  if (/安全|开盖|舱盖|冷却|水泵|故障|绕过|强制|联锁|safety|pump|bypass/i.test(question)) {
    return `${mode}${guard.summary}${guard.action}`;
  }
  if (/浇水|补水|水分|土壤|盆土|湿度|water|soil/i.test(question)) return `${mode}${water.summary}${water.action}`;
  if (/光|照度|阴天|lux|light/i.test(question)) return `${mode}${light.summary}${light.action}`;
  return `${mode}${light.summary}${water.summary}${guard.summary}${guard.action}`;
}
