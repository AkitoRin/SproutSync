/**
 * PC 端 A/C 模拟输入：默认只打印并校验，只有显式 --send 才连接 Broker。
 *
 * 本工具不加载 backend/.env，不订阅或发布 command，不操作执行器。
 * 所有消息固定标记为 SIM，不能作为三块开发板 REAL 通信验收证据。
 */
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {validateMessage} from '../contract/mqtt-v1/validate.mjs';
import {PUBLISH_INTENT} from '../contract/mqtt-v1/topics.mjs';

const requireBackend = createRequire(new URL('../backend/package.json', import.meta.url));
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_INTERVAL_MS = 1000;

export const HELP = `SproutSync：PC 模拟 A/C 输入（全部是 SIM）

仅查看，不联网：
  node tools/sim-inputs.mjs
  node tools/sim-inputs.mjs --dry-run

明确发送到已准备好的 Broker：
  node tools/sim-inputs.mjs --send

发送前由本地终端提供以下环境变量；不自动读取任何 .env：
  SPROUTSYNC_SIM_MQTT_URL          例如 mqtt://127.0.0.1:1883
  SPROUTSYNC_SIM_A_USERNAME        当前 ACL 为 A
  SPROUTSYNC_SIM_A_PASSWORD        A 的本地私有密码
  SPROUTSYNC_SIM_C_USERNAME        当前 ACL 为 C
  SPROUTSYNC_SIM_C_PASSWORD        C 的本地私有密码

可选：--interval-ms <毫秒>（默认 1000） --timeout-ms <毫秒>（默认 5000）
场景：A 光照 35 → C OPEN → C COVER_OPENED → C CLOSED。
每次发送使用独立临时 client ID；C 的 state/event 共享递增 seq。
全部 retain=false；不使用 SERVER 冒充设备，不包含控制命令。
发布回调只证明发送步骤完成；QoS 0 无 Broker PUBACK，B 接收仍须看串口。
`;

/**
 * 创建符合 contract 的固定模拟场景；可传入 bootId 以重现去重/启动会话测试。
 *
 * @param {{bootIdA?: string, bootIdC?: string}} options 两个模拟设备各自的启动会话。
 * @returns {object[]} 按发送顺序排列的 Topic、SIM 消息、QoS 和 retain 标志。
 */
export function createSimScenario({bootIdA = `sim-a-${randomUUID()}`, bootIdC = `sim-c-${randomUUID()}`} = {}) {
  const make = (nodeId, bootId, kind, seq, data, quality, qos) => ({
    nodeId, topic: `sproutsync/v1/${kind}/${nodeId}`, qos, retain: false,
    message: {
      schemaVersion: 1, kind, senderId: nodeId, bootId, seq,
      uptimeMs: (seq + 1) * 1000, source: 'SIM', quality, data
    }
  });
  const scenario = [
    make('A', bootIdA, 'telemetry', 0, {lux: 35}, {lux: 'ok'}, 0),
    make('C', bootIdC, 'state', 0, {coverState: 'OPEN'}, {imu: 'ok'}, 1),
    make('C', bootIdC, 'event', 1, {eventCode: 'COVER_OPENED', coverState: 'OPEN'}, {imu: 'ok'}, 1),
    make('C', bootIdC, 'state', 2, {coverState: 'CLOSED'}, {imu: 'ok'}, 1)
  ];
  validateSimScenario(scenario);
  return scenario;
}

/** 发送前同时核对契约、模拟来源、节点发布意图和非 retained 边界。 */
export function validateSimScenario(scenario) {
  if (!Array.isArray(scenario) || scenario.length === 0) throw new Error('模拟场景不能为空');
  for (const entry of scenario) {
    const result = validateMessage(entry.topic, entry.message);
    if (!result.ok) throw new Error(`模拟消息不符合契约：${result.errors.join('; ')}`);
    if (!['A', 'C'].includes(entry.nodeId) || entry.nodeId !== entry.message.senderId ||
        entry.message.source !== 'SIM' || !['telemetry', 'state', 'event'].includes(entry.message.kind) ||
        !PUBLISH_INTENT[entry.nodeId].includes(entry.topic)) {
      throw new Error('模拟输入只允许 A/C 使用自身 Topic 发布 SIM 遥测、状态和事件');
    }
    if (entry.retain !== false || ![0, 1].includes(entry.qos)) {
      throw new Error('模拟输入要求 retain=false，QoS 只能为 0 或 1');
    }
  }
  return scenario;
}

function integerOption(value, name, minimum) {
  if (!/^\d+$/.test(String(value))) throw new Error(`${name} 必须是整数`);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum || number > 60_000) {
    throw new Error(`${name} 必须处于 ${minimum} 到 60000 毫秒之间`);
  }
  return number;
}

/** 严格解析开关；未知参数不能意外开启发送。 */
export function parseCliArgs(argv) {
  const options = {mode: 'dry-run', intervalMs: DEFAULT_INTERVAL_MS, timeoutMs: DEFAULT_TIMEOUT_MS};
  let modeChosen = null;
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--send' || argument === '--dry-run') {
      if (modeChosen && modeChosen !== argument) throw new Error('--send 与 --dry-run 不能同时使用');
      modeChosen = argument;
      options.mode = argument === '--send' ? 'send' : 'dry-run';
    } else if (argument === '--interval-ms' || argument === '--timeout-ms') {
      options[argument === '--interval-ms' ? 'intervalMs' : 'timeoutMs'] =
        integerOption(argv[++index], argument, argument === '--interval-ms' ? 0 : 1);
    } else throw new Error(`不支持的参数：${argument}；运行 --help 查看用法`);
  }
  return options;
}

/** 只读取专属 SIM 环境变量，不复用 SERVER 身份，也不泄露凭据值。 */
function readSendConfig(env) {
  let url;
  try { url = new URL(env.SPROUTSYNC_SIM_MQTT_URL); }
  catch { throw new Error('请设置有效的 SPROUTSYNC_SIM_MQTT_URL'); }
  if (!['mqtt:', 'mqtts:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || !url.hostname || !['', '/'].includes(url.pathname)) {
    throw new Error('SPROUTSYNC_SIM_MQTT_URL 仅允许不含凭据的 mqtt:// 或 mqtts:// Broker 地址');
  }
  const credentials = Object.fromEntries(['A', 'C'].map(nodeId => {
    const username = env[`SPROUTSYNC_SIM_${nodeId}_USERNAME`];
    const password = env[`SPROUTSYNC_SIM_${nodeId}_PASSWORD`];
    if (username !== nodeId || typeof password !== 'string' || password.length === 0) {
      throw new Error(`请提供独立的 ${nodeId} 账户：SPROUTSYNC_SIM_${nodeId}_USERNAME 必须为 ${nodeId}，并填写对应 PASSWORD`);
    }
    return [nodeId, {username, password}];
  }));
  return {url: url.toString(), credentials};
}

/** 在 CONNECT 或 publish 回调完成前等待，错误、关闭和超时均返回脱敏错误。 */
function clientStep(client, nodeId, label, timeoutMs, start) {
  return new Promise((resolveStep, rejectStep) => {
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.removeListener('error', onError);
      client.removeListener('close', onClose);
      client.removeListener('connect', onConnect);
      if (error) rejectStep(error);
      else resolveStep();
    };
    const onError = () => finish(new Error(`${nodeId} ${label}失败；请检查网络、认证和 ACL`));
    const onClose = () => finish(new Error(`${nodeId} ${label}期间连接已关闭`));
    const onConnect = packet => packet?.returnCode ? onError() : finish();
    const timer = setTimeout(() => finish(new Error(`${nodeId} ${label}超时`)), timeoutMs);
    client.once('error', onError);
    client.once('close', onClose);
    if (label === 'MQTT CONNECT') client.once('connect', onConnect);
    try { start(error => error ? onError() : finish()); }
    catch { onError(); }
  });
}

/** 最终始终关闭客户端；清理也有时间上限，避免失败后留下后台重连。 */
function closeClient(client, timeoutMs) {
  return new Promise(resolveClose => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveClose();
    };
    const timer = setTimeout(() => {
      try { client.stream?.destroy(); } catch { /* 清理失败不输出底层错误中的私有连接信息。 */ }
      finish();
    }, Math.min(timeoutMs, 2000));
    try { client.end(true, {}, finish); } catch { finish(); }
  });
}

/**
 * 明确发送 SIM 场景；单元测试注入 mqttClientFactory，不连接真实 Broker。
 *
 * 两个客户端分别以 A/C 认证，client ID 独立且不会挤掉真实板子的固定 ID。
 * 不进行 SUBSCRIBE；QoS 0 回调不构成接收证明，B 侧仍需串口观察。
 */
export async function sendSimScenario({
  scenario = createSimScenario(), env = process.env, mqttClientFactory,
  timeoutMs = DEFAULT_TIMEOUT_MS, intervalMs = DEFAULT_INTERVAL_MS, log = console.log
} = {}) {
  validateSimScenario(scenario);
  timeoutMs = integerOption(timeoutMs, 'timeoutMs', 1);
  intervalMs = integerOption(intervalMs, 'intervalMs', 0);
  const config = readSendConfig(env);
  const factory = mqttClientFactory ?? requireBackend('mqtt').connect;
  const clients = new Map();
  const disconnected = new Set();
  const runId = randomUUID();
  try {
    for (const nodeId of ['A', 'C']) {
      let client;
      try {
        client = factory(config.url, {
          ...config.credentials[nodeId], clientId: `sproutsync-sim-${nodeId}-${runId}`,
          protocolVersion: 4, clean: true, reconnectPeriod: 0, connectTimeout: timeoutMs,
          keepalive: 30, queueQoSZero: false, resubscribe: false
        });
      } catch { throw new Error(`${nodeId} MQTT 客户端初始化失败`); }
      clients.set(nodeId, client);
      client.on('error', () => disconnected.add(nodeId));
      client.on('close', () => disconnected.add(nodeId));
      await clientStep(client, nodeId, 'MQTT CONNECT', timeoutMs, () => {});
      log(`[SIM] ${nodeId} MQTT 已连接（独立认证身份）`);
    }
    for (let index = 0; index < scenario.length; index++) {
      const entry = scenario[index];
      if (index > 0 && intervalMs > 0) await delay(intervalMs);
      if (disconnected.has(entry.nodeId)) throw new Error(`${entry.nodeId} MQTT 连接已失效，停止发送`);
      const client = clients.get(entry.nodeId);
      await clientStep(client, entry.nodeId, '发布', timeoutMs, callback => {
        client.publish(entry.topic, JSON.stringify(entry.message), {qos: entry.qos, retain: false}, callback);
      });
      log(`[SIM] 发布回调完成 ${entry.topic} seq=${entry.message.seq} qos=${entry.qos} retain=false`);
    }
    return {mode: 'send', source: 'SIM', published: scenario.length, realDeviceVerification: false};
  } finally {
    await Promise.all([...clients.values()].map(client => closeClient(client, timeoutMs)));
  }
}

/** CLI 可注入 fake，默认 dry-run 不创建任何 MQTT 客户端。 */
export async function runCli(argv = process.argv.slice(2), dependencies = {}) {
  const options = parseCliArgs(argv);
  const log = dependencies.log ?? console.log;
  if (options.help) { log(HELP); return {mode: 'help'}; }
  const scenario = createSimScenario();
  if (options.mode === 'dry-run') {
    log('[SIM][DRY-RUN] 以下 4 条消息均通过 contract 校验；没有连接 Broker，也没有发送。');
    for (const entry of scenario) log(JSON.stringify(entry));
    return {mode: 'dry-run', scenario};
  }
  log('[SIM] 明确发送模拟 A/C 输入；本次结果不能标记为三板 REAL PASS。');
  return sendSimScenario({...dependencies, ...options, scenario});
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch(error => {
    console.error(`[SIM] ${error.message}`);
    process.exitCode = 1;
  });
}
