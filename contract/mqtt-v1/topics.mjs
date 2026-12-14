export const TOPIC_PREFIX = 'sproutsync/v1';
export const DEVICES = Object.freeze(['A', 'B', 'C']);
export const KINDS = Object.freeze(['telemetry', 'state', 'event', 'command', 'ack']);

/**
 * 解析一条 SproutSync MQTT v1 Topic。
 *
 * 设备消息 Topic 的最后一段表示发送者。command Topic 不同：最后一段表示
 * 目标设备，而消息信封中的发送者必须是 SERVER。
 *
 * @param {unknown} topic 要解析的 MQTT Topic。
 * @returns {{kind: string, id: string, identityRole: 'sender'|'target'}|null}
 *     Topic 元数据；Topic 不属于当前契约时返回 null。
 */
export function parseTopic(topic) {
  if (typeof topic !== 'string') return null;
  const parts = topic.split('/');
  if (parts.length !== 4 || parts[0] !== 'sproutsync' || parts[1] !== 'v1') return null;
  const [,, kind, id] = parts;
  if (!KINDS.includes(kind)) return null;
  if (kind === 'command') return id === 'B' ? {kind, id, identityRole: 'target'} : null;
  if (kind === 'ack') return id === 'B' ? {kind, id, identityRole: 'sender'} : null;
  return DEVICES.includes(id) ? {kind, id, identityRole: 'sender'} : null;
}

const freezeMatrix = matrix => Object.freeze(Object.fromEntries(
  Object.entries(matrix).map(([role, topics]) => [role, Object.freeze([...topics])])
));

/**
 * 供测试和文档使用的发布意图表。
 *
 * 这张表不是认证规则，也不会被 Mosquitto 自动加载。
 */
export const PUBLISH_INTENT = freezeMatrix({
  A: [
    'sproutsync/v1/telemetry/A',
    'sproutsync/v1/state/A',
    'sproutsync/v1/event/A'
  ],
  B: [
    'sproutsync/v1/telemetry/B',
    'sproutsync/v1/state/B',
    'sproutsync/v1/event/B',
    'sproutsync/v1/ack/B'
  ],
  C: [
    'sproutsync/v1/telemetry/C',
    'sproutsync/v1/state/C',
    'sproutsync/v1/event/C'
  ],
  SERVER: ['sproutsync/v1/command/B']
});

/**
 * SERVER 消费设备消息，B 消费 A 的环境数据、C 的倾角与维护信号，
 * 以及发给自己的 command Topic。
 *
 * 这张表只描述计划中的 ACL，不会改变 Broker 的实际状态。
 */
export const SUBSCRIBE_INTENT = freezeMatrix({
  A: [],
  B: [
    'sproutsync/v1/telemetry/A',
    'sproutsync/v1/state/C',
    'sproutsync/v1/event/C',
    'sproutsync/v1/telemetry/C',
    'sproutsync/v1/command/B'
  ],
  C: [],
  SERVER: [
    'sproutsync/v1/telemetry/+',
    'sproutsync/v1/state/+',
    'sproutsync/v1/event/+',
    'sproutsync/v1/ack/B'
  ]
});

/**
 * 用于评审 ACL 映射的发布/订阅汇总视图。
 */
export const ACL_MATRIX = Object.freeze({
  A: Object.freeze({publish: PUBLISH_INTENT.A, subscribe: SUBSCRIBE_INTENT.A}),
  B: Object.freeze({publish: PUBLISH_INTENT.B, subscribe: SUBSCRIBE_INTENT.B}),
  C: Object.freeze({publish: PUBLISH_INTENT.C, subscribe: SUBSCRIBE_INTENT.C}),
  SERVER: Object.freeze({publish: PUBLISH_INTENT.SERVER, subscribe: SUBSCRIBE_INTENT.SERVER})
});
