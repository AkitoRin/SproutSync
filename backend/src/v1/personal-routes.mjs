import {DEFAULTS, LIMITS, profileSnapshot, saveProfile} from './care-profile.mjs';
import {registerCommandRoutes} from './commands.mjs';
import {registerDeviceSessionRoutes} from './device-sessions.mjs';
import {jsonBody, objectSchema} from './request-body.mjs';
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

const isRealHardware = chamber => chamber?.source === 'REAL' && chamber.id === 'SS-CHAMBER-B01';
const isDemo = session => session.user.isDemo || session.authMethod === 'DEMO';

export function registerPersonalRoutes(app, {auth, store, chambers, qr, consoleReads, clock, repository, commands}) {
  app.register(async scope => {
    scope.decorateRequest('personalSession', null);
    scope.decorateRequest('hardwareChamber', null);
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

    async function requireRealHardware(request) {
      const {chamber} = chambers.current(userId(request));
      if (!chamber) throw new RequestError(403, 'CHAMBER_NOT_BOUND', '请先绑定舱体');
      if (!isRealHardware(chamber)) {
        throw new RequestError(403, 'SIM_CHAMBER_NO_HARDWARE', '当前舱体没有可远程操作的硬件');
      }
      if (isDemo(request.personalSession)) {
        throw new RequestError(403, 'DEMO_HARDWARE_FORBIDDEN', '演示会话无权操作真实硬件');
      }
      request.hardwareChamber = chamber;
    }

    const hardwareRoute = {...protectedRoute, preHandler: requireRealHardware};
    registerCommandRoutes(scope, {hardwareRoute, commands, commandStore: repository.commands, personalStore: store});
    registerDeviceSessionRoutes(scope, {hardwareRoute, repository, commands, clock, store});

    function saveRules(request) {
      const id = userId(request);
      const profile = saveProfile(store, id, request.body, now());
      const {chamber} = chambers.current(id);
      if (!isRealHardware(chamber) || isDemo(request.personalSession)) return profile;
      const deviceSyncRequestId = commands.syncConfig({userId: id, chamberId: chamber.id}, profile.values, 'CARE_PROFILE');
      return {...profile, deviceSyncRequestId};
    }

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
    scope.put('/auth/profile', {
      config: routeWithDemoPolicy.config,
      onRequest: [requireSession, async request => {
        if (isDemo(request.personalSession)) {
          throw new RequestError(403, 'DEMO_PROFILE_FORBIDDEN', '演示账号不支持修改头像与昵称');
        }
      }],
      ...jsonBody({nickname: {type: 'string'}, avatarDataUrl: {type: 'string', nullable: true}}, [], {strictProperties: true})
    }, request => auth.updateProfile(userId(request), request.body));
    scope.get('/auth/avatar/:userId', (request, reply) => {
      const avatar = store.getUserAvatar(request.params.userId);
      if (!avatar) throw new RequestError(404, 'AVATAR_NOT_FOUND', '头像不存在');
      return reply.type(avatar.mime).header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'public, max-age=3600').send(Buffer.from(avatar.bytes));
    });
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
    }, saveRules);
    scope.post('/care-profile/reset', {
      ...protectedRoute, ...jsonBody({field: {type: 'string', enum: ruleFields}, expectedRevision: revision}, ['expectedRevision'])
    }, saveRules);
  }, {prefix: '/api/v1'});
}
