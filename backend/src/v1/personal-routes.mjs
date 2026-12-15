import {DEFAULTS, LIMITS, profileSnapshot, saveProfile} from './care-profile.mjs';
import {RequestError} from './request-error.mjs';

const login = {type: 'string', minLength: 3, maxLength: 40};
const password = {type: 'string', minLength: 6, maxLength: 72};
const nickname = {type: 'string', maxLength: 100};
const text = {type: 'string', pattern: '\\S', maxLength: 100};
const revision = {type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER};
const plant = {plantName: text, species: text};
const ticket = {type: 'string', maxLength: 128};
const pollSecret = {type: 'string', maxLength: 128};
const ruleFields = Object.keys(DEFAULTS);
const ruleSchema = Object.fromEntries(Object.entries(LIMITS).map(([key, {min, max, step}]) => [
  key, {type: 'integer', minimum: min, maximum: max, multipleOf: step}
]));

function objectSchema(properties, required) {
  return {type: 'object', properties, required, additionalProperties: false};
}

/** 业务 JSON 的类型在 Fastify 为旧查询参数做自动转换之前检查。 */
function checkBodyTypes(value, schema) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RequestError(400, 'INVALID_REQUEST', '请求体必须是 JSON 对象');
  }
  for (const [key, property] of Object.entries(schema.properties)) {
    if (!Object.hasOwn(value, key)) continue;
    if (property.type === 'object') {
      checkBodyTypes(value[key], property);
    } else if (property.type === 'integer' ? !Number.isSafeInteger(value[key]) : typeof value[key] !== property.type) {
      throw new RequestError(400, 'INVALID_REQUEST', `字段 ${key} 的类型无效`);
    }
  }
}

function jsonBody(properties, required) {
  const schema = objectSchema(properties, required);
  return {schema: {body: schema}, async preValidation(request) { checkBodyTypes(request.body, schema); }};
}

export function registerPersonalRoutes(app, {auth, store, chambers, qr, consoleReads, clock}) {
  app.register(async scope => {
    scope.decorateRequest('personalSession', null);
    const parseJson = scope.getDefaultJsonParser('error', 'error');
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', {parseAs: 'string'}, (request, body, done) => {
      if (body.length === 0 && request.routeOptions.config.allowEmptyJson) return done(null, undefined);
      return parseJson(request, body, done);
    });
    scope.addHook('onRequest', async (request, reply) => { reply.header('Cache-Control', 'no-store'); });
    scope.setErrorHandler((error, request, reply) => {
      if (error instanceof RequestError) {
        return reply.code(error.statusCode).send({error: error.message, code: error.code, ...error.details});
      }
      if (error.statusCode >= 400 && error.statusCode < 500) {
        const message = error.validation ? '请求参数不符合接口约束' : '请求格式无效';
        return reply.code(error.statusCode).send({error: message, code: 'INVALID_REQUEST'});
      }
      return reply.code(500).send({error: '暂时无法处理请求', code: 'INTERNAL_ERROR'});
    });

    async function requireSession(request, reply) {
      const session = auth.session(request.headers.authorization, {
        includeDisabledDemo: request.routeOptions.config.includeDisabledDemo
      });
      if (!session) {
        reply.header('WWW-Authenticate', 'Bearer');
        throw new RequestError(401, 'AUTH_REQUIRED', '请使用有效会话登录');
      }
      request.personalSession = session;
    }

    const protectedRoute = {onRequest: requireSession};
    const routeWithDemoPolicy = {...protectedRoute, config: {includeDisabledDemo: true}};
    const emptyJson = {config: {allowEmptyJson: true}};
    const userId = request => request.personalSession.user.id;
    const now = () => new Date(clock()).toISOString();

    scope.post('/auth/register', jsonBody({login, password, nickname}, ['login', 'password']), async (request, reply) => {
      const result = await auth.register(request.body, request.ip);
      return reply.code(201).send(result);
    });
    scope.post('/auth/login', jsonBody({login, password}, ['login', 'password']),
      request => auth.login(request.body, request.ip));
    scope.post('/auth/wechat', jsonBody({code: {...text, maxLength: 512}, nickname}, ['code']),
      request => auth.wechat(request.body, request.ip));
    scope.post('/auth/demo', emptyJson, request => auth.demo(request.ip));
    scope.get('/auth/me', protectedRoute, request => ({
      user: request.personalSession.user,
      authMethod: request.personalSession.authMethod,
      ...chambers.current(userId(request)),
      careProfile: profileSnapshot(store.getCareProfile(userId(request)))
    }));
    scope.post('/auth/logout', {...protectedRoute, ...emptyJson}, request => auth.logout(request.personalSession.tokenHash));

    const qrTicketBody = jsonBody({ticket}, ['ticket']);
    const qrProofBody = jsonBody({ticket, pollSecret}, ['ticket', 'pollSecret']);
    scope.post('/auth/qr/create', emptyJson, async (request, reply) => reply.code(201).send(await qr.create(request.ip)));
    scope.post('/auth/qr/poll', qrProofBody, request => qr.poll(request.body));
    scope.post('/auth/qr/scan', {...routeWithDemoPolicy, ...qrTicketBody},
      request => qr.scan(request.body, request.personalSession));
    scope.post('/auth/qr/confirm', {...routeWithDemoPolicy, ...qrTicketBody},
      request => qr.decide(request.body, request.personalSession, 'CONFIRMED'));
    scope.post('/auth/qr/reject', {...routeWithDemoPolicy, ...qrTicketBody},
      request => qr.decide(request.body, request.personalSession, 'REJECTED'));
    scope.post('/auth/qr/exchange', qrProofBody, request => qr.exchange(request.body));

    scope.get('/console/overview', routeWithDemoPolicy, request => consoleReads.overview(request.personalSession));
    scope.get('/console/history', {...routeWithDemoPolicy, schema: {querystring: objectSchema({
      days: {type: 'integer', enum: [7, 30]}, limit: {type: 'integer', minimum: 1, maximum: 200}
    }, [])}}, request => consoleReads.history(request.personalSession, request.query));

    scope.get('/chambers/current', protectedRoute, request => chambers.current(userId(request)));
    scope.post('/chambers/bind', {
      ...protectedRoute,
      ...jsonBody({method: {type: 'string', enum: ['nfc', 'qr', 'code']}, payload: {...text, maxLength: 2048},
        claimCode: {type: 'string', maxLength: 512}, ...plant}, ['method', 'payload'])
    }, request => {
      auth.limit(`bind:${request.ip}`, 30);
      return chambers.bind(request.personalSession.user, request.body);
    });
    scope.post('/chambers/unbind', {...protectedRoute, ...jsonBody({bindingRevision: revision}, ['bindingRevision'])},
      request => chambers.unbind(userId(request), request.body.bindingRevision));
    scope.put('/plants/current', {...protectedRoute, ...jsonBody(plant, Object.keys(plant))}, request => ({
      plant: store.savePlant(userId(request), {plantName: request.body.plantName.trim(), species: request.body.species.trim()}, now())
    }));

    scope.get('/care-profile', protectedRoute, request => profileSnapshot(store.getCareProfile(userId(request))));
    scope.put('/care-profile', {
      ...protectedRoute, ...jsonBody({values: objectSchema(ruleSchema, ruleFields), expectedRevision: revision}, ['values', 'expectedRevision'])
    }, request => saveProfile(store, userId(request), request.body, now()));
    scope.post('/care-profile/reset', {
      ...protectedRoute, ...jsonBody({field: {type: 'string', enum: ruleFields}, expectedRevision: revision}, ['expectedRevision'])
    }, request => saveProfile(store, userId(request), request.body, now()));
  }, {prefix: '/api/v1'});
}
