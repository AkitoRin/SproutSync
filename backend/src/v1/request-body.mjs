import {RequestError} from './request-error.mjs';

export function objectSchema(properties, required = []) {
  return {type: 'object', properties, required, additionalProperties: false};
}

/** 在 Fastify 自动转换参数前检查 JSON 的原始类型。 */
function checkBodyTypes(value, schema, strictProperties) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RequestError(400, 'INVALID_REQUEST', '请求体必须是 JSON 对象');
  }
  if (strictProperties && Object.keys(value).some(key => !Object.hasOwn(schema.properties, key))) {
    throw new RequestError(400, 'INVALID_REQUEST', '请求体包含不支持的字段');
  }
  for (const [key, property] of Object.entries(schema.properties)) {
    if (!Object.hasOwn(value, key) || (value[key] === null && property.nullable === true)) continue;
    if (property.type === 'object') {
      checkBodyTypes(value[key], property, strictProperties);
      continue;
    }
    const valid = property.type === 'integer' ? Number.isSafeInteger(value[key]) :
      property.type === 'array' ? Array.isArray(value[key]) : typeof value[key] === property.type;
    if (!valid) throw new RequestError(400, 'INVALID_REQUEST', `字段 ${key} 的类型无效`);
  }
}

export function jsonBody(properties, required = [], {optional = false, strictProperties = false} = {}) {
  const schema = objectSchema(properties, required);
  return {
    ...(optional ? {config: {allowEmptyJson: true}} : {}), schema: {body: schema},
    async preValidation(request) {
      if (optional && request.body === undefined) request.body = {};
      checkBodyTypes(request.body, schema, strictProperties);
    }
  };
}
