/**
 * MQTT 适配器：连接 Broker，订阅 telemetry/state/event 和 B 的 ACK，
 * 对每条消息做大小、UTF-8、JSON、Topic 和 Schema 校验，附带 retain/qos/dup
 * 报文元数据与服务端 UTC 接收时间后交给回调处理。
 * 订阅以 SUBACK 实际授权为准，QoS 降级视为未就绪。
 * 发布 B 的命令前校验契约。消息入库与命令业务由调用方处理。
 */
import mqtt from 'mqtt';
import {TextDecoder} from 'node:util';
import {ACK_TOPIC, COMMAND_TOPIC, INBOUND_SUBSCRIPTIONS} from './config.mjs';
import {validateMessage} from '@sproutsync/contract/mqtt-v1/validate.mjs';

const MAX_PAYLOAD_BYTES = 8192;
const decoder = new TextDecoder('utf-8', {fatal: true});

/**
 * 校验设备上报入口。source 是设备声明；发布权限仍依赖 Broker 的账号和 ACL。
 * @param {string} topic 收到的完整主题。
 * @param {Buffer|string} payload 原始字节或离线测试 JSON。
 * @returns {object} 校验结果；非法消息不进入业务存储。
 */
export function validateIncomingPayload(topic, payload) {
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  if (bytes.length > MAX_PAYLOAD_BYTES) {
    return {ok: false, topic, payloadText: '[payload omitted: too large]', errors: ['payload exceeds 8192 bytes']};
  }
  let payloadText = '';
  let message;
  try {
    payloadText = decoder.decode(bytes);
    message = JSON.parse(payloadText);
  } catch {
    return {ok: false, topic, payloadText, errors: ['invalid UTF-8 or JSON']};
  }
  if (topic !== ACK_TOPIC && !/^sproutsync\/v1\/(telemetry|state|event)\/[ABC]$/.test(topic)) {
    return {ok: false, topic, payloadText, message, errors: ['Topic is outside the device ingress scope']};
  }
  const result = validateMessage(topic, message);
  return {ok: result.ok, topic, payloadText, message, errors: result.errors};
}

/**
 * 创建设备上报与命令使用的 MQTT 3.1.1 客户端。
 * 连接与订阅成功分别记录；保留 retain/qos/dup 和服务器 UTC 接收时间给存储层。
 */
export function createMqttIngress({
  config, onValidMessage, onInvalidMessage, mqttClientFactory = mqtt.connect,
  logger = console, clock = () => new Date()
}) {
  const status = {connected: false, subscriptionsReady: false, lastError: null};
  const client = mqttClientFactory(config.mqttUrl, {
    protocolVersion: 4,
    clientId: config.mqttClientId,
    clean: true,
    reconnectPeriod: 2000,
    connectTimeout: 10000,
    keepalive: 60,
    resubscribe: false,
    username: config.mqttUsername || undefined,
    password: config.mqttPassword || undefined
  });
  client.on('connect', () => {
    status.connected = true;
    status.subscriptionsReady = false;
    status.lastError = null;
    client.subscribe(INBOUND_SUBSCRIPTIONS, (error, grants = []) => {
      const incomplete = Object.entries(INBOUND_SUBSCRIPTIONS).some(([topic, {qos}]) =>
        !grants.some(grant => grant.topic === topic && grant.qos === qos));
      if (error || incomplete) {
        status.lastError = 'MQTT subscription rejected or QoS grant mismatch';
        logger.error('[SproutSync][SERVER][MQTT] 订阅未全部获准，请检查 ACL 和 SUBACK');
        return;
      }
      status.subscriptionsReady = true;
      logger.log('[SproutSync][SERVER][MQTT] telemetry=0 state=1 event=1 ack/B=1 订阅确认');
    });
  });
  client.on('message', (topic, payload, packet = {}) => {
    const receivedAt = clock().toISOString();
    const metadata = {retain: packet.retain === true, qos: packet.qos ?? 0, dup: packet.dup === true};
    const result = {...validateIncomingPayload(topic, payload), receivedAt, metadata};
    try {
      if (result.ok) onValidMessage(result);
      else onInvalidMessage(result);
    } catch {
      status.lastError = 'message processing failed';
      logger.error('[SproutSync][SERVER] 消息处理失败；未确认入库');
    }
  });
  for (const event of ['close', 'offline']) {
    client.on(event, () => {
      status.connected = false;
      status.subscriptionsReady = false;
    });
  }
  client.on('error', () => {
    status.lastError = 'MQTT connection error';
    // 不输出 URL、密码或任意原始 payload，避免日志包含凭据。
    logger.error('[SproutSync][SERVER][MQTT] 连接错误，请检查服务状态和本机私有配置');
  });
  return {
    client, status,
    publishCommand(commandEnvelope) {
      const result = validateMessage(COMMAND_TOPIC, commandEnvelope);
      if (!result.ok) throw new TypeError(`Invalid command/B envelope: ${result.errors.join(', ')}`);
      if (!status.connected) {
        throw Object.assign(new Error('MQTT_NOT_CONNECTED'), {statusCode: 503, code: 'MQTT_NOT_CONNECTED'});
      }
      return new Promise((resolve, reject) => {
        client.publish(COMMAND_TOPIC, JSON.stringify(commandEnvelope), {qos: 1, retain: false},
          error => error ? reject(error) : resolve());
      });
    },
    close: () => new Promise(resolve => client.end(true, {}, resolve))
  };
}
