import {randomBytes} from 'node:crypto';
import {profileSnapshot} from './care-profile.mjs';
import {jsonBody, objectSchema} from './request-body.mjs';
import {RequestError} from './request-error.mjs';

const ACK_WAIT_MS = 2500;
const COMMAND_TTL_MS = 8000;
const mqttDisconnected = () => new RequestError(503, 'MQTT_NOT_CONNECTED', 'MQTT 尚未连接');

export function createCommandService({store, getIngress, clock, logger}) {
  const ackWaiters = new Map();

  function prepare(context, data, origin) {
    const ingress = getIngress();
    if (!ingress?.status.connected) throw mqttDisconnected();
    const envelope = {
      schemaVersion: 1, kind: 'command', senderId: 'SERVER', targetNodeId: 'B',
      requestId: `cmd-${randomBytes(16).toString('hex')}`, issuedAtMs: clock(), ttlMs: COMMAND_TTL_MS,
      data: {...data, origin}
    };
    store.insert(envelope, {...context, origin});
    return {ingress, envelope};
  }

  async function publish({ingress, envelope}) {
    try {
      await ingress.publishCommand(envelope);
    } catch (error) {
      const failure = error.code === 'MQTT_NOT_CONNECTED' ? mqttDisconnected() :
        new RequestError(503, 'MQTT_PUBLISH_FAILED', '命令发布失败');
      store.failPending(envelope.requestId, failure.code, new Date(clock()).toISOString());
      throw failure;
    }
  }

  return {
    async issue(context, data, origin) {
      const prepared = prepare(context, data, origin);
      const {requestId} = prepared.envelope;
      let timer;
      const firstAck = new Promise(resolve => {
        ackWaiters.set(requestId, resolve);
        timer = setTimeout(resolve, ACK_WAIT_MS);
      });
      try {
        // B 的回执可能在发布回调之前到达，先注册等待者并独立计时。
        const record = await Promise.race([firstAck, publish(prepared).then(() => firstAck)]);
        return record ?? store.get(context.chamberId, requestId);
      } finally {
        clearTimeout(timer);
        ackWaiters.delete(requestId);
      }
    },

    observeAck(record) {
      ackWaiters.get(record.requestId)?.(record);
    },

    syncConfig(context, config, origin) {
      if (!getIngress()?.status.connected) return null;
      const reportFailure = () => logger.error('[SproutSync][SERVER] B 板配置下发失败');
      try {
        const prepared = prepare(context, {action: 'UPDATE_CONFIG', config}, origin);
        void publish(prepared).catch(reportFailure);
        return prepared.envelope.requestId;
      } catch {
        reportFailure();
        return null;
      }
    }
  };
}

const originField = {type: 'string', enum: ['MP', 'WEB']};
const bool = {type: 'boolean'};
const integer = (minimum, maximum) => ({type: 'integer', minimum, maximum});

export function registerCommandRoutes(scope, {hardwareRoute, commands, commandStore, personalStore}) {
  const optionalBody = {optional: true, strictProperties: true};
  const send = async (request, reply, data) => {
    const record = await commands.issue({
      userId: request.personalSession.user.id, chamberId: request.hardwareChamber.id
    }, data, request.body.origin ?? 'WEB');
    return reply.code(record.ack ? 200 : 202).send(record);
  };

  scope.post('/commands/water', {
    ...hardwareRoute, ...jsonBody({durationMs: integer(500, 3000), origin: originField}, [], optionalBody)
  }, (request, reply) => {
    const {values} = profileSnapshot(personalStore.getCareProfile(request.personalSession.user.id));
    const maximum = Math.min(values.waterMaxSec * 1000, 3000);
    const durationMs = request.body.durationMs ?? Math.min(2000, maximum);
    if (durationMs > maximum) {
      throw new RequestError(400, 'WATER_DURATION_EXCEEDS_PROFILE', '浇水时长超过当前守护规则上限', {maxDurationMs: maximum});
    }
    return send(request, reply, {action: 'WATER_ONCE', durationMs});
  });

  scope.post('/commands/light', {
    ...hardwareRoute, ...jsonBody({lightOn: bool, durationMs: integer(1000, 86_400_000), autoResume: bool,
      origin: originField}, ['lightOn'], {strictProperties: true})
  }, (request, reply) => {
    const {lightOn, durationMs, autoResume} = request.body;
    return send(request, reply, autoResume ? {action: 'UPDATE_CONFIG', config: {autoLight: true}} :
      {action: 'SET_LIGHT', lightOn, ...(durationMs === undefined ? {} : {durationMs})});
  });

  scope.post('/commands/stop', {
    ...hardwareRoute, ...jsonBody({resume: bool, origin: originField}, [], optionalBody)
  }, (request, reply) => send(request, reply, request.body.resume ?
    {action: 'UPDATE_CONFIG', config: {clearStop: true}} : {action: 'STOP_ALL'}));

  scope.get('/commands', {
    ...hardwareRoute, schema: {querystring: objectSchema({limit: integer(1, 200)})}
  }, request => ({commands: commandStore.list(request.hardwareChamber.id, request.query.limit ?? 20)}));

  scope.get('/commands/:requestId', {
    ...hardwareRoute, schema: {params: objectSchema({requestId: {type: 'string', maxLength: 128}}, ['requestId'])}
  }, request => {
    const command = commandStore.get(request.hardwareChamber.id, request.params.requestId);
    if (!command) throw new RequestError(404, 'COMMAND_NOT_FOUND', '找不到该命令');
    return command;
  });
}
