import {createAdvisorService} from './advisor.mjs';
import {careAnalytics} from './analytics.mjs';
import {createAuthService} from './auth.mjs';
import {profileSnapshot} from './care-profile.mjs';
import {createChamberService} from './chambers.mjs';
import {createConsoleService} from './console.mjs';
import {registerPersonalRoutes} from './personal-routes.mjs';
import {createQrLoginService} from './qr-login.mjs';
import {readUpstreamJson} from './upstream.mjs';
import {createWeatherService} from './weather.mjs';
import {createWechatQrRenderer} from './wechat-qr.mjs';
import {PersonalStorage} from '../storage/personal.mjs';

const source = {enum: ['REAL', 'SIM']};
const namedText = {type: 'string', maxLength: 100};
const location = {
  lat: {type: 'number', minimum: -90, maximum: 90},
  lon: {type: 'number', minimum: -180, maximum: 180},
  city: namedText
};
const plant = {plantName: namedText, species: namedText};
const nonblankText = {type: 'string', pattern: '\\S'};
const objectSchema = (properties, required = []) => ({
  type: 'object', additionalProperties: false, properties, required
});

const weatherQuery = {
  ...location,
  resolveCity: {enum: ['0', '1']}
};

export function registerV1Routes(app, {config, repository, fetchImpl, clock, timeoutSignal, getHealth}) {
  const upstream = (url, options) => readUpstreamJson(fetchImpl, url, options);
  const getWeather = createWeatherService({config, clock, timeoutSignal, upstream});
  const advisor = createAdvisorService({config, repository, clock, timeoutSignal, upstream, getWeather});
  const store = new PersonalStorage(repository);
  const auth = createAuthService({store, config, clock, timeoutSignal, upstream});
  const chambers = createChamberService({store, config, clock});
  const renderWechatQr = createWechatQrRenderer({config, fetchImpl, clock, timeoutSignal});
  const qr = createQrLoginService({store, auth, config, clock, renderWechatQr});
  const consoleReads = createConsoleService({config, repository, store, chambers, clock, getHealth});
  registerPersonalRoutes(app, {auth, store, chambers, qr, consoleReads, clock});

  function personalization(request, reply) {
    const session = auth.session(request.headers.authorization);
    if (!session) return null;
    const userId = session.user.id;
    reply.header('Cache-Control', 'no-store');
    return {userId, ...chambers.current(userId), careProfile: profileSnapshot(store.getCareProfile(userId))};
  }

  app.get('/api/v1/weather', {schema: {querystring: objectSchema(weatherQuery)}}, request => getWeather(request.query));
  app.get('/api/v1/ai/advice', {
    schema: {querystring: objectSchema({source, ...plant, ...location})}
  }, (request, reply) => advisor.advice(request.query, personalization(request, reply)));
  app.post('/api/v1/ai/chat', {
    schema: {body: objectSchema({
      source, ...plant,
      question: {...nonblankText, maxLength: 2000},
      history: {type: 'array', items: objectSchema({
        role: {enum: ['user', 'assistant']}, content: {...nonblankText, maxLength: 4000}
      }, ['role', 'content'])},
      weather: {anyOf: [objectSchema({
        city: namedText, label: namedText, source: namedText,
        temp: {type: ['number', 'null']}, humidity: {type: ['number', 'null'], minimum: 0, maximum: 100}
      }), {type: 'null'}]}
    }, ['question'])}
  }, (request, reply) => advisor.chat(request.body, personalization(request, reply)));
  app.get('/api/v1/analytics', {
    schema: {querystring: objectSchema({days: {type: 'integer', enum: [7, 30]}, source})}
  }, request => careAnalytics(repository, {...request.query, now: clock(), maxAgeMs: config.observationMaxAgeMs}));
}
