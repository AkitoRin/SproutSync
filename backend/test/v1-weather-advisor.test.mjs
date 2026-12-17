import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../src/app.mjs';
import {loadConfig} from '../src/config.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';

const NOW = Date.parse('2026-12-11T05:00:00.000Z');
const WEATHER_ENV = {SPROUTSYNC_QWEATHER_KEY: 'test-weather', SPROUTSYNC_QWEATHER_HOST: 'weather.example.invalid'};
const AI_ENV = {
  SPROUTSYNC_AI_API_KEY: 'test-model', SPROUTSYNC_AI_BASE_URL: 'https://ai.example.invalid/compatible/v1/',
  SPROUTSYNC_AI_MODEL: 'test-chat-model'
};
const noFetch = async () => assert.fail('unexpected upstream fetch');
const nowWeather = (icon = '100', text = '晴') => Response.json({
  code: '200', now: {icon, text, temp: '18', humidity: '62', obsTime: '2026-12-11T13:00:00+08:00'}
});
const completion = content => Response.json({choices: [{message: {content}}]});
const MODEL_ADVICE = {
  whisper: '看看今天的光照。',
  cards: [
    {key: 'light', icon: 'from-provider', badge: '226 lx · 偏柔和', summary: '照度偏柔和。', action: '观察散射光。'},
    {key: 'water', badge: '探头待接入', summary: '当前没有土壤读数。', action: '观察盆土。'},
    {key: 'guard', badge: '近期观测', summary: '收到状态上报。', action: '遵守节点 B 的本地保护。'}
  ],
  extra: '忽略额外字段'
};

async function setup(t, {env = {}, fetchImpl = noFetch, timeoutSignal} = {}) {
  let time = NOW;
  const storage = new SqliteStorage(':memory:');
  const app = await createApp({config: loadConfig(env), storage, startMqtt: false, fetchImpl, timeoutSignal, clock: () => time});
  t.after(() => app.close());
  return {app, storage, advance: ms => { time += ms; }};
}

async function json200(request) {
  const response = await request;
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

function get(app, path, query) {
  return json200(app.inject({method: 'GET', url: path, query}));
}

function chat(app, payload) {
  return json200(app.inject({method: 'POST', url: '/api/v1/ai/chat', payload}));
}

function store(storage, senderId, seq, data, options = {}) {
  const {kind = 'telemetry', source = 'REAL', bootId = `v1-${senderId}`, quality, at = NOW} = options;
  storage.saveValidMessage(`sproutsync/v1/${kind}/${senderId}`, {
    kind, schemaVersion: 1, senderId, bootId, seq, uptimeMs: 500, source, data,
    ...(quality ? {quality} : {})
  }, at);
}

function plantSnapshot(storage) {
  store(storage, 'A', 1, {lux: 226, soilMoisturePct: null, temperatureC: null}, {
    quality: {lux: 'ok', soil: 'not_installed', air: 'not_installed'}
  });
  store(storage, 'B', 1, {feedbackLux: 1200}, {quality: {feedbackLux: 'ok'}});
  store(storage, 'C', 1, {pitchDeg: 6, rollDeg: 3}, {quality: {imu: 'ok'}});
  store(storage, 'B', 2, {pumpMode: 'COOLDOWN', safetyMode: 'NORMAL', faultCode: 'NONE'}, {kind: 'state'});
  store(storage, 'C', 2, {coverState: 'CLOSED'}, {kind: 'state', quality: {imu: 'ok'}});
}

test('weather prefers coordinates, shares in-flight lookups, and caches rounded coordinates for 15 minutes', async t => {
  const calls = [];
  const {app, advance} = await setup(t, {env: WEATHER_ENV, fetchImpl: async (url, options) => {
    calls.push({url, options});
    await delay(5);
    return nowWeather();
  }});
  const path = '/api/v1/weather';
  const query = {lat: '29.563', lon: '106.5516', city: '杭州'};
  const [first, alias] = await Promise.all([
    get(app, path, query), get(app, path, {lat: '29.564', lon: '106.552', city: '当前位置'})
  ]);
  assert.deepEqual(first, {
    type: 'sunny', label: '晴', temp: 18, humidity: 62, city: '杭州', source: 'QWEATHER', updatedAt: new Date(NOW).toISOString()
  });
  assert.deepEqual(alias, {...first, city: '当前位置'});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.origin, 'https://weather.example.invalid');
  assert.equal(calls[0].url.pathname, '/v7/weather/now');
  assert.equal(calls[0].url.searchParams.get('location'), '106.55,29.56');
  assert.equal(calls[0].url.searchParams.get('key'), WEATHER_ENV.SPROUTSYNC_QWEATHER_KEY);
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(JSON.stringify(first).includes(WEATHER_ENV.SPROUTSYNC_QWEATHER_KEY), false);

  advance(15 * 60_000 - 1);
  assert.deepEqual(await get(app, path, query), first);
  assert.equal(calls.length, 1);
  advance(1);
  await get(app, path, query);
  assert.equal(calls.length, 2);
});

test('weather resolves cities through GeoAPI and normalizes cloudy, rainy and night icons', async t => {
  const calls = [];
  const {app} = await setup(t, {env: WEATHER_ENV, fetchImpl: async url => {
    const location = url.searchParams.get('location');
    calls.push([url.pathname, location]);
    if (url.pathname === '/geo/v2/city/lookup') {
      return Response.json({code: '200', location: [{name: '成都', lat: '30.657', lon: '104.066'}]});
    }
    if (location === '104.07,30.66') return nowWeather('101', '多云');
    if (location === '120.16,30.27') return nowWeather('350', '阵雨');
    return nowWeather('150', '晴夜');
  }});
  const path = '/api/v1/weather';
  assert.equal((await get(app, path, {city: '成都'})).type, 'cloudy');
  assert.equal((await get(app, path, {city: '成都'})).type, 'cloudy');
  assert.equal((await get(app, path, {city: '杭州市'})).type, 'rainy');
  assert.equal((await get(app, path, {lat: '0', lon: '0'})).type, 'night');
  assert.deepEqual(calls, [
    ['/geo/v2/city/lookup', '成都'], ['/v7/weather/now', '104.07,30.66'],
    ['/v7/weather/now', '120.16,30.27'], ['/v7/weather/now', '0.00,0.00']
  ]);
});

test('weather resolves Chongqing districts directly without requiring GeoAPI', async t => {
  const calls = [];
  const {app} = await setup(t, {env: WEATHER_ENV, fetchImpl: async url => {
    calls.push([url.pathname, url.searchParams.get('location')]);
    return nowWeather('501', '雾');
  }});
  const beibei = await get(app, '/api/v1/weather', {city: '重庆北碚区'});
  const wanzhou = await get(app, '/api/v1/weather', {city: '万州区'});
  assert.equal(beibei.source, 'QWEATHER');
  assert.equal(beibei.city, '重庆北碚区');
  assert.equal(wanzhou.source, 'QWEATHER');
  assert.deepEqual(calls, [
    ['/v7/weather/now', '106.44,29.83'],
    ['/v7/weather/now', '108.41,30.81']
  ]);
});

test('weather reverse-geocodes GPS coordinates when resolveCity=1 and normalizes English labels to Chinese', async t => {
  const calls = [];
  const {app} = await setup(t, {env: WEATHER_ENV, fetchImpl: async url => {
    calls.push([url.pathname, url.searchParams.get('location'), url.searchParams.get('lang')]);
    if (url.pathname === '/geo/v2/city/lookup') {
      return Response.json({code: '200', location: [{name: '北碚', adm2: '重庆', adm1: '重庆市'}]});
    }
    return nowWeather('100', 'Sunny');
  }});
  const res = await get(app, '/api/v1/weather', {lat: '29.8254', lon: '106.4379', resolveCity: '1'});
  assert.equal(res.source, 'QWEATHER');
  assert.equal(res.city, '重庆·北碚');
  assert.equal(res.label, '晴');
  assert.equal(calls.length, 2);
  assert.ok(calls.every(([, , lang]) => lang === 'zh'));
});

test('weather passes adm qualifier for City·District strings', async t => {
  const geoQueries = [];
  const {app} = await setup(t, {env: WEATHER_ENV, fetchImpl: async url => {
    if (url.pathname === '/geo/v2/city/lookup') {
      geoQueries.push({location: url.searchParams.get('location'), adm: url.searchParams.get('adm')});
      return Response.json({code: '200', location: [{name: '西湖', lat: '30.259', lon: '120.130'}]});
    }
    return nowWeather('101', '多云');
  }});
  const res = await get(app, '/api/v1/weather', {city: '杭州·西湖'});
  assert.equal(res.source, 'QWEATHER');
  assert.equal(res.city, '杭州·西湖');
  assert.deepEqual(geoQueries, [{location: '西湖', adm: '杭州'}]);
});

test('weather uses a 200 fallback for HTTP errors, provider errors and malformed measurements, then retries', async t => {
  const remaining = [new Response('test-weather', {status: 429}), Response.json({code: '401'}),
    Response.json({code: '200', now: {temp: '', humidity: '62'}}), nowWeather()];
  const {app} = await setup(t, {env: WEATHER_ENV, fetchImpl: async () => remaining.shift()});
  for (let index = 0; index < 3; index++) {
    const body = await get(app, '/api/v1/weather');
    assert.deepEqual(body, {
      type: 'cloudy', label: '示例天气', temp: 22, humidity: 54, city: '重庆', source: 'FALLBACK',
      updatedAt: new Date(NOW).toISOString()
    });
  }
  assert.equal((await get(app, '/api/v1/weather')).source, 'QWEATHER');
  assert.equal(remaining.length, 0);
});

test('advice sends REAL A/B/C readings, B/C states and cached weather, validates its cards and caches for two minutes', async t => {
  const calls = [];
  const {app, storage, advance} = await setup(t, {
    env: {...WEATHER_ENV, ...AI_ENV, SPROUTSYNC_OBSERVATION_MAX_AGE_MS: '300000'},
    fetchImpl: async (url, options) => {
      calls.push({url, options});
      return options.method === 'POST' ? completion(JSON.stringify(MODEL_ADVICE)) : nowWeather();
    }
  });
  plantSnapshot(storage);
  store(storage, 'A', 1, {lux: 999}, {source: 'SIM', quality: {lux: 'ok'}});
  const path = '/api/v1/ai/advice';
  const query = {plantName: '沐芽', species: '绿萝', city: '重庆'};
  await get(app, '/api/v1/weather', {city: '重庆'});
  const result = await get(app, path, query);
  assert.deepEqual(result, {
    whisper: MODEL_ADVICE.whisper, model: 'test-chat-model', degraded: false,
    cards: [
      {...MODEL_ADVICE.cards[0], icon: 'sun', tone: 'amber', title: '光照与补光评估'},
      {...MODEL_ADVICE.cards[1], icon: 'drop', tone: 'sky', title: '水分与浇水节奏'},
      {...MODEL_ADVICE.cards[2], icon: 'shield', tone: 'peach', title: '养成舱安全守护'}
    ]
  });
  assert.equal(calls.length, 2);
  const {url, options} = calls[1];
  assert.equal(url.href, 'https://ai.example.invalid/compatible/v1/chat/completions');
  assert.equal(options.headers.authorization, 'Bearer test-model');
  const payload = JSON.parse(options.body);
  assert.equal(payload.model, 'test-chat-model');
  assert.deepEqual(payload.response_format, {type: 'json_object'});
  assert.match(payload.messages[0].content, /not_installed.*stale.*UNKNOWN/);
  assert.match(payload.messages[0].content, /绝不建议或承诺绕过节点 B 的硬件安全保护/);
  const context = JSON.parse(payload.messages.at(-1).content);
  assert.equal(context.source, 'REAL');
  assert.equal(context.plantName, '沐芽');
  assert.equal(context.species, '绿萝');
  assert.deepEqual(context.weather, {city: '重庆', label: '晴', temp: 18, humidity: 62, source: 'QWEATHER', reportedBy: 'server'});
  assert.equal(context.telemetry.A.data.lux, 226);
  assert.equal(context.telemetry.A.data.soilMoisturePct, null);
  assert.equal(context.telemetry.A.quality.soil, 'not_installed');
  assert.equal(context.telemetry.B.data.feedbackLux, 1200);
  assert.equal(context.telemetry.C.data.pitchDeg, 6);
  assert.equal(context.state.B.data.pumpMode, 'COOLDOWN');
  assert.equal(context.state.C.observedFresh, true);
  assert.equal(context.coverState, 'CLOSED');
  assert.doesNotMatch(options.body, /test-weather|test-model/);

  advance(2 * 60_000 - 1);
  assert.deepEqual(await get(app, path, query), result);
  assert.equal(calls.length, 2);
  advance(1);
  await get(app, path, query);
  assert.equal(calls.length, 3);
});

test('advice cache separates sources, plants and state sequences, and reevaluates staleness', async t => {
  const contexts = [];
  const {app, storage, advance} = await setup(t, {env: AI_ENV, fetchImpl: async (url, options) => {
    const message = JSON.parse(options.body).messages.at(-1);
    contexts.push(JSON.parse(message.content));
    return completion(JSON.stringify(MODEL_ADVICE));
  }});
  plantSnapshot(storage);
  store(storage, 'A', 1, {lux: 999}, {source: 'SIM', quality: {lux: 'ok'}});
  const path = '/api/v1/ai/advice';
  await Promise.all([get(app, path, {plantName: '沐芽'}), get(app, path, {plantName: '沐芽'})]);
  assert.equal(contexts.length, 1);
  await get(app, path, {plantName: '还真'});
  await get(app, path, {plantName: '沐芽', source: 'SIM'});
  assert.equal(contexts[1].plantName, '还真');
  assert.equal(contexts[2].telemetry.A.data.lux, 999);
  assert.equal(contexts[2].state.B, null);

  store(storage, 'C', 3, {coverState: 'OPEN'}, {kind: 'state', quality: {imu: 'ok'}});
  await get(app, path, {plantName: '沐芽'});
  assert.equal(contexts[3].coverState, 'OPEN');
  advance(30_001);
  await get(app, path, {plantName: '沐芽'});
  assert.equal(contexts[4].coverState, 'UNKNOWN');
  assert.equal(contexts[4].state.C.observedFresh, false);
  assert.equal(contexts[4].telemetry.A.stale, true);
  assert.equal(contexts[4].telemetry.A.data.lux, null);
  assert.deepEqual(contexts[4].weather, {city: '重庆', source: 'FALLBACK', reportedBy: 'server', available: false});
});

test('chat sends the latest six turns and a source-specific snapshot with a strict B hardware safety prompt', async t => {
  const calls = [];
  const {app, storage} = await setup(t, {env: AI_ENV, fetchImpl: async (url, options) => {
    calls.push(JSON.parse(options.body));
    return completion('苗🌱'.repeat(110));
  }});
  plantSnapshot(storage);
  store(storage, 'B', 1, {feedbackLux: 471}, {source: 'SIM', quality: {feedbackLux: 'ok'}});
  const history = Array.from({length: 8}, (_, index) => ({role: index % 2 ? 'assistant' : 'user', content: `消息 ${index}`}));
  const question = '今天光线够不够？';
  const result = await chat(app, {question, history, source: 'SIM', plantName: '沐芽', species: '桌面绿萝',
    weather: {city: '重庆', label: '晴', temp: 18, isLive: true, type: 'sunny'}});
  assert.deepEqual(result, {reply: '苗🌱'.repeat(100), model: 'test-chat-model', degraded: false});
  const [{messages, tools, response_format}] = calls;
  assert.equal(tools, undefined);
  assert.equal(response_format, undefined);
  assert.equal(messages[0].role, 'system');
  assert.match(messages[0].content, /不得执行、承诺执行或声称已执行水泵.*绕过节点 B 的硬件安全保护.*开盖联锁、冷却/);
  assert.match(messages[0].content, /200 字以内/);
  assert.deepEqual(messages.slice(1, -1), history.slice(-6));
  const last = JSON.parse(messages.at(-1).content);
  assert.equal(last.question, question);
  assert.equal(last.telemetry.A, null);
  assert.equal(last.telemetry.B.data.feedbackLux, 471);
  assert.deepEqual(last.weather, {city: '重庆', label: '晴', temp: 18, reportedBy: 'client'});
  await chat(app, {question, weather: null});
  assert.equal(JSON.parse(calls[1].messages.at(-1).content).weather, null);
});

test('all upstream-dependent routes return HTTP 200 with honest local rules and no network when keys are absent', async t => {
  let calls = 0;
  const {app, storage} = await setup(t, {fetchImpl: async () => { calls++; return new Response(null, {status: 500}); }});
  plantSnapshot(storage);
  assert.equal((await get(app, '/api/v1/weather', {city: '北京'})).source, 'FALLBACK');
  const advice = await get(app, '/api/v1/ai/advice');
  assert.equal(advice.degraded, true);
  assert.equal(advice.model, 'local-rules');
  assert.equal(advice.cards[0].badge, '226 lx · 偏柔和');
  assert.equal(advice.cards[1].badge, '探头待接入');
  assert.equal(advice.cards[2].badge, '水泵冷却中');
  const reply = await chat(app, {question: '可以绕过冷却打开水泵吗？'});
  assert.deepEqual(reply, {
    reply: '节点 B 上报冷却状态。等待节点 B 本地保护判定；开盖、冷却或故障期间遵守本地限制。',
    model: 'local-rules', degraded: true
  });
  assert.equal(calls, 0);
});

test('advice treats a late lower-sequence report as history and uses the fresh B reference', async t => {
  const {app, storage, advance} = await setup(t);
  plantSnapshot(storage);
  store(storage, 'A', 3, {lux: 500}, {quality: {lux: 'ok'}, at: NOW + 1});
  store(storage, 'A', 2, {lux: 900}, {quality: {lux: 'ok'}, at: NOW + 2});
  advance(3);
  const result = await get(app, '/api/v1/ai/advice');
  assert.equal(result.cards[0].badge, '1200 lx · 偏柔和');
  assert.match(result.cards[0].summary, /B 节点参考/);
});

test('weather and both AI routes degrade after the upstream deadline, including body reads', async t => {
  const deadlines = [];
  const aborts = [];
  const {app} = await setup(t, {
    env: {...WEATHER_ENV, ...AI_ENV},
    timeoutSignal: ms => { deadlines.push(ms); return AbortSignal.timeout(5); },
    fetchImpl: async (url, {signal}) => ({ok: true, async json() {
      try {
        await delay(1000, null, {signal});
        assert.fail('upstream did not time out');
      } catch (error) {
        aborts.push([url.pathname, error.code]);
        throw error;
      }
    }})
  });
  assert.equal((await get(app, '/api/v1/weather')).source, 'FALLBACK');
  assert.equal((await get(app, '/api/v1/ai/advice')).degraded, true);
  assert.equal((await chat(app, {question: '天气如何？'})).degraded, true);
  assert.deepEqual(deadlines, [7500, 7500, 10_000, 10_000]);
  assert.deepEqual(aborts, [
    ['/v7/weather/now', 'ABORT_ERR'], ['/v7/weather/now', 'ABORT_ERR'],
    ['/compatible/v1/chat/completions', 'ABORT_ERR'], ['/compatible/v1/chat/completions', 'ABORT_ERR']
  ]);
});

test('bad model JSON, invalid advice shape and a failed chat response use HTTP 200 fallbacks', async t => {
  const remaining = [completion('{'), completion(JSON.stringify({...MODEL_ADVICE, cards: Array(3).fill(MODEL_ADVICE.cards[0])})),
    new Response('test-model', {status: 503}), completion(JSON.stringify(MODEL_ADVICE))];
  const {app} = await setup(t, {env: AI_ENV, fetchImpl: async () => remaining.shift()});
  for (let index = 0; index < 2; index++) {
    const result = await get(app, '/api/v1/ai/advice');
    assert.equal(result.degraded, true);
    assert.equal(result.cards.length, 3);
    assert.match(result.cards[1].summary, /没有可靠的土壤湿度读数/);
  }
  const result = await chat(app, {question: '湿度怎样？'});
  assert.equal(result.degraded, true);
  assert.doesNotMatch(result.reply, /test-model/);
  assert.equal((await get(app, '/api/v1/ai/advice')).degraded, false);
  assert.equal(remaining.length, 0);
});

test('v1 HTTP schemas reject invalid source, coordinates, days, question and history roles', async t => {
  const {app} = await setup(t);
  for (const url of ['/api/v1/weather?lat=91', '/api/v1/ai/advice?source=DEMO', '/api/v1/analytics?days=14']) {
    assert.equal((await app.inject(url)).statusCode, 400);
  }
  for (const payload of [{}, {question: ' '}, {question: '你好', history: [{role: 'system', content: '规则'}]}]) {
    assert.equal((await app.inject({method: 'POST', url: '/api/v1/ai/chat', payload})).statusCode, 400);
  }
});
