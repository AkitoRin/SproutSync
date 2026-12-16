/**
 * 定位：服务端配置的唯一来源。
 * 职责：
 *    声明 SERVER 订阅主题与 QoS 等级、环境变量的读取与严格校验、数据库路径。
 *
 */
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

/** 固定项目根路径 */
// import.meta.url：当前这个模块文件自己的地址，解析相对路径时以它为锚点。fileURLToPath：把 file:// URL 转成本机路径。
export const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const COMMAND_TOPIC = 'sproutsync/v1/command/B';
export const ACK_TOPIC = 'sproutsync/v1/ack/B';
// 声明 SERVER 订阅的主题
export const INBOUND_TOPICS = Object.freeze([
  'sproutsync/v1/telemetry/+', 'sproutsync/v1/state/+', 'sproutsync/v1/event/+', ACK_TOPIC
]);
// 冻结主题与对应的订阅 QoS
// Object.freeze(x) 浅冻结，让对象变成只读：不能加属性、不能删属性、不能改属性值
export const INBOUND_SUBSCRIPTIONS = Object.freeze({
  [INBOUND_TOPICS[0]]: Object.freeze({qos: 0}),
  [INBOUND_TOPICS[1]]: Object.freeze({qos: 1}),
  [INBOUND_TOPICS[2]]: Object.freeze({qos: 1}),
  [ACK_TOPIC]: Object.freeze({qos: 1})
});

/** 严格检查整数配置，避免错误端口或负数超时被静默忽略 */
function integerConfig(value, fallback, name, maximum) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${name} 必须是 1 到 ${maximum} 之间的整数`);
  }
  return parsed;
}

function booleanConfig(value, fallback, name) {
  const text = value?.trim().toLowerCase();
  if (!text) return fallback;
  if (text === 'true' || text === 'false') return text === 'true';
  throw new Error(`${name} 必须是 true 或 false`);
}

/** 从本机环境变量读取配置并校验 */
export function loadConfig(env = process.env) {
  // 端口必须是 1~65535 之间的整数
  const port = integerConfig(env.SPROUTSYNC_SERVER_PORT, 3000, 'HTTP 端口', 65535);
  const brokerUrl = new URL(env.SPROUTSYNC_MQTT_URL ?? 'mqtt://127.0.0.1:1883');
  // 凭据只允许通过环境变量提供，禁止放进 URL
  if (!['mqtt:', 'mqtts:'].includes(brokerUrl.protocol) || brokerUrl.username || brokerUrl.password) {
    throw new Error('Broker 地址须为 mqtt/mqtts URL；请不要在 Broker URL 中添加连接凭据');
  }
  const isProduction = env.NODE_ENV === 'production';
  const wechatQrEnvVersion = env.SPROUTSYNC_WECHAT_QR_ENV_VERSION?.trim() || 'trial';
  if (!['trial', 'develop', 'release'].includes(wechatQrEnvVersion)) {
    throw new Error('SPROUTSYNC_WECHAT_QR_ENV_VERSION 必须是 trial、develop 或 release');
  }
  // 返回配置冻结对象
  return Object.freeze({
    host: env.SPROUTSYNC_SERVER_HOST ?? '127.0.0.1',
    port,
    mqttUrl: brokerUrl.toString(),
    // 允许空字符串，表示匿名连接; ?? 表示左边是 null/undefined 才取右边（默认值）
    mqttUsername: env.SPROUTSYNC_MQTT_USERNAME ?? '',
    mqttPassword: env.SPROUTSYNC_MQTT_PASSWORD ?? '',
    mqttClientId: env.SPROUTSYNC_MQTT_CLIENT_ID ?? `sproutsync-server-${process.pid}`,
    qweatherKey: env.SPROUTSYNC_QWEATHER_KEY?.trim() ?? '',
    qweatherHost: env.SPROUTSYNC_QWEATHER_HOST?.trim() || 'devapi.qweather.com',
    aiBaseUrl: env.SPROUTSYNC_AI_BASE_URL?.trim() || 'https://api.deepseek.com/v1',
    aiApiKey: env.SPROUTSYNC_AI_API_KEY?.trim() ?? '',
    aiModel: env.SPROUTSYNC_AI_MODEL?.trim() || 'deepseek-chat',
    isProduction,
    allowDemoAuth: booleanConfig(env.SPROUTSYNC_ALLOW_DEMO_AUTH, !isProduction, 'SPROUTSYNC_ALLOW_DEMO_AUTH'),
    wechatAppId: env.SPROUTSYNC_WECHAT_APPID?.trim() ?? '',
    wechatSecret: env.SPROUTSYNC_WECHAT_SECRET?.trim() ?? '',
    wechatQrEnvVersion,
    realChamberNfcUid: env.SPROUTSYNC_REAL_CHAMBER_NFC_UID?.trim() ?? '',
    realChamberClaimCode: env.SPROUTSYNC_REAL_CHAMBER_CLAIM_CODE?.trim() ?? '',
    allowDefaultRealClaim: !isProduction,
    // 服务端判定窗口必须在 1~86400000ms（24h）之间；不代表设备生成时间或物理安全状态
    observationMaxAgeMs: integerConfig(env.SPROUTSYNC_OBSERVATION_MAX_AGE_MS, 30000, '观察窗口', 86400000),
    dbPath: env.SPROUTSYNC_DB_PATH === ':memory:' ? ':memory:' :
      // 项目根目录 + 配置的相对路径，避免 npm workspace 把数据库写到 backend/data。
      resolve(PROJECT_ROOT, env.SPROUTSYNC_DB_PATH ?? 'data/sproutsync.sqlite')
  });
}
