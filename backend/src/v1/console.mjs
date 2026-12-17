import {careAnalytics, careDateWindow} from './analytics.mjs';
import {profileSnapshot} from './care-profile.mjs';
import {hasStateFault} from './care-rules.mjs';
import {candidateFields} from './device-sessions.mjs';
import {RequestError} from './request-error.mjs';

const LEVEL_ORDER = {danger: 0, warning: 1, info: 2};

function orderedObservations(telemetry, state) {
  return (state?.receivedAt ?? '') > (telemetry?.receivedAt ?? '') ? [state, telemetry] : [telemetry, state];
}

function currentDevices(repository, options) {
  const telemetry = repository.getLatestTelemetry(options);
  const fresh = repository.listFreshCandidates(options);
  return Object.fromEntries(['A', 'B', 'C'].map(node => {
    const latestTelemetry = telemetry[node] ?? null;
    const state = node === 'A' ? null : repository.getCurrentState(node, options);
    const currentState = state ? {...state, data: JSON.parse(state.payloadJson).data} : null;
    const [newest, older] = orderedObservations(latestTelemetry, currentState);
    return [node, {
      latestTelemetry,
      ...(node === 'A' ? {} : {currentState}),
      ...(node === 'C' ? {potTilt: repository.getPotTiltState(options)} : {}),
      observedFresh: Boolean(latestTelemetry?.observedFresh || currentState?.observedFresh),
      ...candidateFields(fresh.find(candidate => candidate.nodeId === node)),
      quality: {...older?.quality, ...newest?.quality}
    }];
  }));
}

function currentAlerts(devices, source, now) {
  const alerts = [];
  const generatedAt = new Date(now).toISOString();
  for (const [node, {latestTelemetry, currentState, observedFresh, quality, potTilt}] of Object.entries(devices)) {
    const [newest] = orderedObservations(latestTelemetry, currentState);
    function add(code, level, title, detail, at = newest?.receivedAt ?? generatedAt, field) {
      alerts.push({id: [source, node, code, field].filter(Boolean).join(':'), level, node, code, title, detail, at});
    }
    if (potTilt?.state === 'TIPPED') {
      add('POT_TIPPED', 'danger', '花盆倾倒', 'C 板检测到持续侧倾，请检查花盆。', potTilt.observedAt);
    } else if (potTilt?.reportedState === 'TIPPED') {
      add('POT_TILT_UNCONFIRMED', 'warning', '花盆姿态待确认', '上一次有效姿态为倾倒。', potTilt.observedAt);
    }
    if (!newest) {
      add('NODE_UNREPORTED', 'info', `${node} 板等待上报`, '当前数据源暂无该节点的遥测或状态。');
      continue;
    }
    if (!observedFresh) {
      add('NODE_STALE', 'warning', `${node} 板观测陈旧`, '最近的遥测和状态均缺乏有效的近期观测。');
    } else if (node !== 'A' && !currentState?.observedFresh) {
      add('STATE_UNAVAILABLE', 'warning', `${node} 板等待状态`, '已收到近期遥测，当前守护状态仍待确认。');
    }

    if (currentState) {
      const {data, observedFresh: stateFresh, receivedAt} = currentState;
      if (hasStateFault(data)) {
        add('DEVICE_FAULT', stateFresh ? 'danger' : 'warning', `${node} 板故障${stateFresh ? '上报' : '历史记录'}`,
          data.faultCode && data.faultCode !== 'NONE' ? `故障码 ${data.faultCode}` : '最近状态含 FAULT。', receivedAt);
      }
      if (node === 'C' || data.coverState !== undefined) {
        const cover = stateFresh && (node === 'B' || currentState.quality.imu === 'ok') ? data.coverState : 'UNKNOWN';
        if (cover === 'OPEN') {
          add('COVER_OPEN', 'warning', '收到开盖上报', '请留意节点 B 的本地维护保护。', receivedAt);
        } else if (cover !== 'CLOSED') {
          add('COVER_UNKNOWN', 'warning', '舱盖状态待确认', '缺少有效的近期舱盖状态。', receivedAt);
        }
      }
    }

    for (const [sensor, status] of Object.entries(quality)) {
      if (status === 'ok') continue;
      const missing = status === 'not_installed';
      const at = Object.hasOwn(newest.quality, sensor) ? newest.receivedAt :
        (latestTelemetry === newest ? currentState?.receivedAt : latestTelemetry?.receivedAt);
      add(missing ? 'SENSOR_NOT_INSTALLED' : 'SENSOR_QUALITY', missing || status === 'calibrating' ? 'info' : 'warning',
        missing ? '传感器未接入' : '传感器质量提示', `${sensor} 上报 ${status}。`, at, sensor);
    }
  }
  return alerts.sort((left, right) => LEVEL_ORDER[left.level] - LEVEL_ORDER[right.level] || right.at.localeCompare(left.at));
}

export function createConsoleService({config, repository, store, chambers, clock, getHealth}) {
  function currentBinding({user, authMethod}) {
    const demo = user.isDemo || authMethod === 'DEMO';
    if (demo && (config.isProduction || !config.allowDemoAuth)) {
      throw new RequestError(403, 'DEMO_CONSOLE_FORBIDDEN', '演示会话仅可访问开发环境控制台');
    }
    const binding = chambers.current(user.id);
    if (demo && binding.chamber?.source === 'REAL') {
      throw new RequestError(403, 'DEMO_CONSOLE_FORBIDDEN', '演示会话仅可查看 SIM 舱');
    }
    return binding;
  }

  function queryOptions(source) {
    return {source, now: clock(), maxAgeMs: config.observationMaxAgeMs};
  }

  return {
    overview(session) {
      const {user, authMethod} = session;
      const binding = currentBinding(session);
      const personal = {user, authMethod, ...binding, careProfile: profileSnapshot(store.getCareProfile(user.id))};
      if (!binding.chamber) {
        return {accessState: 'BINDING_REQUIRED', ...personal, health: null, devices: null, alerts: [], analytics7d: null, recentEvents: []};
      }
      const options = queryOptions(binding.chamber.source);
      const devices = currentDevices(repository, options);
      const {ok, mqttConnected, subscriptionsReady, commandHandling} = getHealth();
      return {
        accessState: 'READY', ...personal, health: {ok, mqttConnected, subscriptionsReady, commandHandling}, devices,
        alerts: currentAlerts(devices, options.source, options.now),
        analytics7d: careAnalytics(repository, {...options, days: 7}),
        recentEvents: repository.listConsoleRecords({source: options.source, through: options.now, limit: 12})
      };
    },

    history(session, {days = 7, limit = 30}) {
      const {chamber} = currentBinding(session);
      if (!chamber) return {accessState: 'BINDING_REQUIRED', analytics: null, events: []};
      const options = queryOptions(chamber.source);
      const {from} = careDateWindow(options.now, days);
      return {
        accessState: 'READY', source: options.source, analytics: careAnalytics(repository, {...options, days}),
        events: repository.listConsoleRecords({source: options.source, from, through: options.now, limit, includeTelemetry: true})
      };
    }
  };
}
