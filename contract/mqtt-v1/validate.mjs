import Ajv2020 from 'ajv/dist/2020.js';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseTopic} from './topics.mjs';

const schema = JSON.parse(readFileSync(
  fileURLToPath(new URL('./message.schema.json', import.meta.url)),
  'utf8'
));
const ajv = new Ajv2020({
  allErrors: true,
  strict: true,
  strictRequired: false,
  allowUnionTypes: true
});

/**
 * 完整消息信封的 Ajv 2020-12 校验器。
 *
 * 如果调用方已经有 Topic，应优先使用 validateMessage()；这个函数本身
 * 无法检查 Topic 与 senderId 的关系。
 */
export const validateSchema = ajv.compile(schema);
const kindValidators = Object.fromEntries(
  ['telemetry', 'state', 'event', 'command', 'ack']
    .map(kind => [kind, ajv.compile({$ref: schema.$id + '#/$defs/' + kind})])
);

const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const NULL_QUALITY_FIELDS = Object.freeze({
  lux: 'lux',
  soilRaw: 'soil',
  soilMoisturePct: 'soil',
  temperatureC: 'air',
  humidityPct: 'air',
  pitchDeg: 'imu',
  rollDeg: 'imu',
  feedbackLux: 'feedbackLux'
});

/**
 * 把 Ajv 按消息分支产生的错误转换为 CLI 和测试容易阅读的文本。
 * 当消息已经声明 kind 时，使用对应分支校验器，避免同时显示其他消息
 * 类型的无关错误。
 *
 * @param {unknown} message 正在校验的候选消息。
 * @returns {string[]} 适合阅读的 Schema 错误文本。
 */
function schemaErrors(message) {
  const validator = obj(message) && Object.hasOwn(kindValidators, message.kind) ? kindValidators[message.kind] : null;
  const errors = validator ? (validator(message), validator.errors) : validateSchema.errors;
  return (errors ?? []).map(error => {
    const path = error.instancePath || '/';
    return 'schema ' + path + ' ' + error.message;
  });
}

/**
 * 根据线上 Schema 和 MQTT Topic 校验一条消息。
 *
 * Schema 检查 JSON 的结构；额外检查负责比较消息和 Topic，因为 JSON
 * Schema 无法把 Topic 作为输入。本函数只做离线校验，不负责 MQTT 认证、
 * ACL、重放保护、时间新鲜度或执行器授权。
 *
 * @param {unknown} topic 承载这条消息的 MQTT Topic。
 * @param {unknown} message 已解析的 JSON payload。
 * @returns {{ok: boolean, errors: string[]}} 校验结果。
 */
export function validateMessage(topic, message) {
  const info = parseTopic(topic);
  if (!info) return {ok: false, errors: ['invalid Topic']};

  const errors = [];
  if (!validateSchema(message)) errors.push(...schemaErrors(message));
  if (!obj(message)) return {ok: false, errors};

  const need = (condition, messageText) => {
    if (!condition) errors.push(messageText);
  };

  need(message.kind === info.kind, 'kind must match Topic');
  if (info.kind === 'command') {
    need(message.senderId === 'SERVER', 'command senderId must be SERVER');
    need(message.targetNodeId === 'B', 'command targetNodeId must be B');
  } else {
    need(message.senderId === info.id, 'senderId must match Topic');
  }

  if (info.kind === 'telemetry' && obj(message.data) && obj(message.quality)) {
    for (const [field, qualityKey] of Object.entries(NULL_QUALITY_FIELDS)) {
      if (Object.hasOwn(message.data, field) && message.data[field] === null) {
        need(
          Object.hasOwn(message.quality, qualityKey),
          field + ' null requires quality.' + qualityKey
        );
      }
    }
  }

  return {ok: errors.length === 0, errors};
}
