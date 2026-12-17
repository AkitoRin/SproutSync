/**
 * 定位：HTTP、MQTT 和 SQLite 的组装入口。
 * 职责：
 *      注册设备查询和天气、AI 养护、分析路由；
 *      按需启动 MQTT 通道，把通过契约校验的消息交给存储层；
 *      REAL/SIM 数据隔离存储与查询，接口默认只返回 REAL；
 *      通过 storage / mqttClientFactory / logger 注入测试替身。
 * B 的本地安全裁决独立于后端命令服务。
 */
import Fastify from 'fastify';
import {loadConfig} from './config.mjs';
import {createMqttIngress} from './mqtt-ingress.mjs';
import {SqliteStorage} from './storage/sqlite.mjs';
import {createCommandService} from './v1/commands.mjs';
import {candidateFields} from './v1/device-sessions.mjs';
import {registerV1Routes} from './v1/routes.mjs';

// JSON Schema 约束：nodeId 必须是 A/B/C，source 必须是 REAL/SIM
const nodeParams = {
  type: 'object',
  properties: {
    nodeId: {enum: ['A', 'B', 'C']}
  },
  required: ['nodeId']
};
const sourceQuery = {
  type: 'object',
  additionalProperties: false,
  properties: {
    source: {enum: ['REAL', 'SIM']}
  }
};
/**
 * 创建查询服务。真实/模拟数据分别查询；观察超时不冒充 LWT 在线判断。
 * @param {object} options 私有配置 config，可注入存储 storage，MQTT 测试工厂 mqttClientFactory
 * @returns {Promise<object>} 可 listen/inject/close 的 Fastify 实例。
 */
export async function createApp({
  config = loadConfig(), storage, startMqtt = true, mqttClientFactory, logger = console,
  fetchImpl = globalThis.fetch, clock = Date.now, timeoutSignal = AbortSignal.timeout
} = {}) {
  const app = Fastify({logger: false});
  const repository = storage ?? new SqliteStorage(config.dbPath);
  let ingress = null;
  const commands = createCommandService({store: repository.commands, getIngress: () => ingress, clock, logger});
  const getHealth = () => ({
    ok: true,
    mqttConnected: ingress?.status.connected ?? false,
    subscriptionsReady: ingress?.status.subscriptionsReady ?? false,
    mqttError: ingress?.status.lastError ?? null,
    commandHandling: 'enabled'
  });
  // Fastify 的路由公式：app.METHOD(path 路径, {schema: 校验规则}, handler 处理函数)
  // schema 用于请求校验和 OpenAPI 文档生成；参数不合法直接 400，handler 根本不会被调用
  app.get('/health', getHealth);

  app.get(
    '/devices',
    {schema: {querystring: sourceQuery}},
    async request => {
      const options = {source: request.query.source ?? 'REAL', now: clock(), maxAgeMs: config.observationMaxAgeMs};
      const fresh = repository.listFreshCandidates(options);
      return repository.listDevices(options).map(device => ({
        ...device, ...candidateFields(fresh.find(candidate => candidate.nodeId === device.nodeId)),
        ...(device.nodeId === 'C' ? {potTilt: repository.getPotTiltState(options)} : {})
      }));
    }
  );

  app.get(
    '/devices/:nodeId/telemetry',
    {schema: {
        params: nodeParams,
        querystring: {
          ...sourceQuery,
          properties: {
            ...sourceQuery.properties,
            limit: {
              type: 'integer',
              minimum: 1,
              maximum: 200
            }
          }
        }
      }
    },
    async request => repository.listTelemetry(
      request.params.nodeId,
      request.query.limit,
      {source: request.query.source ?? 'REAL'})
  );

  app.get(
    '/devices/:nodeId/state',
    {schema: {params: nodeParams, querystring: sourceQuery}},
    async request => repository.getCurrentState(
      request.params.nodeId,
      {source: request.query.source ?? 'REAL', maxAgeMs: config.observationMaxAgeMs})
  );

  registerV1Routes(app, {config, repository, fetchImpl, clock, timeoutSignal, getHealth, commands});

  if (startMqtt) {
    ingress = createMqttIngress({
      config, mqttClientFactory, logger, clock: () => new Date(clock()),
      onValidMessage: ({topic, message, receivedAt, metadata}) => {
        const result = repository.saveValidMessage(topic, message, receivedAt, metadata);
        if (result.command) commands.observeAck(result.command);
        logger.log(`[SproutSync][SERVER] ${result.outcome} ${topic} source=${message.source} boot=${message.bootId} seq=${message.seq}`);
      },
      onInvalidMessage: ({topic, payloadText, errors, receivedAt}) => {
        repository.saveInvalidMessage(topic, payloadText, errors, receivedAt);
        logger.error(`[SproutSync][SERVER] 报文未通过契约校验 topic=${topic}`);
      }
    });
  }

  app.addHook('onClose', async () => {
    // 断开 MQTT 连接，等待 Broker 响应 SUBACK
    await ingress?.close();
    // 处理完毕后再关闭数据库，避免 SQLite 被占用
    repository.close();
  });

  return app;
}
