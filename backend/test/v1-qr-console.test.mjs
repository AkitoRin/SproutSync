import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {mkdtempSync, readFileSync, rmSync, rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../src/app.mjs';
import {loadConfig, INBOUND_SUBSCRIPTIONS} from '../src/config.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';

const NOW = Date.parse('2026-12-14T12:00:00.000Z');
const iso = (timestamp = NOW) => new Date(timestamp).toISOString();
const WECHAT_ENV = {SPROUTSYNC_WECHAT_APPID: 'fixture-appid', SPROUTSYNC_WECHAT_SECRET: 'fixture-appsecret'};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aOoAAAAASUVORK5CYII=', 'base64');
const digest = secret => createHash('sha256').update(secret).digest('hex');
const noFetch = async () => assert.fail('unexpected upstream request');

async function setup(t, {env = {}, fetchImpl = noFetch, timeoutSignal, mqttClientFactory} = {}) {
  let time = NOW;
  const storage = new SqliteStorage(':memory:');
  const app = await createApp({storage, config: loadConfig(env), startMqtt: Boolean(mqttClientFactory), mqttClientFactory,
    logger: {log() {}, error() {}}, fetchImpl, timeoutSignal, clock: () => time});
  t.after(() => app.close());
  return {app, storage, advance: ms => { time += ms; }};
}

function inject(app, method, path, {token, payload, headers = {}, remoteAddress} = {}) {
  return app.inject({method, url: `/api/v1${path}`, payload, remoteAddress,
    headers: {...headers, ...(token ? {authorization: `Bearer ${token}`} : {})}});
}

async function request(app, method, path, {status = 200, ...options} = {}) {
  const response = await inject(app, method, path, options);
  assert.equal(response.statusCode, status, `${method} ${path}: ${response.body}`);
  assert.equal(response.headers['cache-control'], 'no-store');
  return response.json();
}

const register = (app, login) => request(app, 'POST', '/auth/register', {
  status: 201, payload: {login, password: 'fixture-password', nickname: login}
});
const qr = (app, operation, options) => request(app, 'POST', `/auth/qr/${operation}`, options);
const createTicket = (app, options = {}) => qr(app, 'create', {status: 201, ...options});
const proof = ({ticket, pollSecret}) => ({ticket, pollSecret});

test('005 to 006 migrates a disk database, retains the existing account and binding, and labels the old token LEGACY', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'sproutsync-qr-v5-'));
  const databasePath = join(directory, 'v5.sqlite');
  let app;
  let storage;
  t.after(async () => {
    if (app) await app.close();
    else storage?.close();
    rmSync(databasePath, {force: true});
    rmdirSync(directory);
  });
  const legacy = new DatabaseSync(databasePath);
  const oldToken = 'B'.repeat(43);
  try {
    legacy.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    const migrations = ['001_initial.sql', '002_receipts_and_observed_sessions.sql', '003_candidate_boot_sessions.sql',
      '004_session_confirmations.sql', '005_auth_chambers_care_profiles.sql'];
    for (const [index, file] of migrations.entries()) {
      legacy.exec(readFileSync(new URL(`../database/migrations/${file}`, import.meta.url), 'utf8'));
      legacy.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(index + 1, iso());
    }
    legacy.prepare(`INSERT INTO users (id, nickname, wechat_app_id, wechat_openid, created_at, updated_at)
      VALUES ('v5-user', 'v5-owner', 'old-app', 'old-openid', ?, ?)`).run(iso(), iso());
    legacy.prepare("INSERT INTO user_sessions VALUES (?, 'v5-user', ?, ?, NULL)")
      .run(digest(oldToken), iso(), iso(NOW + 60_000));
    legacy.prepare("UPDATE chambers SET owner_user_id = 'v5-user', bound_at = ? WHERE source = 'SIM'").run(iso());
    legacy.prepare("INSERT INTO plants (user_id, plant_name, species, updated_at) VALUES ('v5-user', '芽', '绿萝', ?)").run(iso());
    legacy.prepare("INSERT INTO care_profiles (user_id, revision, updated_at) VALUES ('v5-user', 4, ?)").run(iso());
  } finally { legacy.close(); }

  storage = new SqliteStorage(databasePath);
  assert.deepEqual(storage.database.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
    .map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(storage.database.prepare('SELECT auth_method FROM user_sessions').get().auth_method, 'LEGACY');
  assert.equal(storage.database.prepare("SELECT type FROM sqlite_master WHERE name = 'idx_qr_web_logins_expires_at'").get().type, 'index');
  storage.close();
  storage = null;
  storage = new SqliteStorage(databasePath);
  app = await createApp({storage, config: loadConfig({}), clock: () => NOW, startMqtt: false, fetchImpl: noFetch});
  const me = await request(app, 'GET', '/auth/me', {token: oldToken});
  assert.equal(me.authMethod, 'LEGACY');
  assert.equal(me.user.id, 'v5-user');
  assert.equal(me.user.avatarUrl, null);
  assert.equal(me.chamber.source, 'SIM');
  assert.equal(me.plant.plantName, '芽');
  assert.equal(me.careProfile.revision, 4);
  const ticket = await createTicket(app);
  const forbidden = await qr(app, 'scan', {payload: {ticket: ticket.ticket}, token: oldToken, status: 403});
  assert.equal(forbidden.code, 'QR_MINI_SESSION_REQUIRED');
});

test('QR create accepts an empty JSON body, persists a digest and keeps all ticket status behind the browser secret', async t => {
  let calls = 0;
  const {app, storage} = await setup(t, {fetchImpl: async () => { calls++; throw new Error('unexpected'); }});
  const login = await createTicket(app, {headers: {'content-type': 'application/json'}});
  assert.match(login.ticket, /^[0-9a-f]{32}$/);
  assert.match(login.pollSecret, /^[A-Za-z0-9_-]{43}$/);
  assert.match(login.confirmCode, /^[A-Z0-9]{4}$/);
  assert.equal(login.expiresAt, iso(NOW + 120_000));
  assert.equal(login.qrPayload, `sproutsync://web-login?ticket=${login.ticket}`);
  assert.equal(login.wxacodeDataUrl, null);
  const row = storage.database.prepare('SELECT * FROM qr_web_logins').get();
  assert.equal(row.poll_secret_hash, digest(login.pollSecret));
  assert.ok(!JSON.stringify(row).includes(login.pollSecret));
  assert.deepEqual(await qr(app, 'poll', {payload: proof(login)}), {
    state: 'PENDING', confirmCode: login.confirmCode, expiresAt: login.expiresAt, consumed: false, scannedByNickname: null
  });
  const wrong = await qr(app, 'poll', {payload: {...proof(login), pollSecret: 'wrong-secret'}, status: 404});
  assert.deepEqual(await qr(app, 'poll', {payload: {...proof(login), ticket: '0'.repeat(32)}, status: 404}), wrong);
  assert.deepEqual(await qr(app, 'exchange', {payload: {...proof(login), pollSecret: 'wrong-secret'}, status: 404}), wrong);
  await qr(app, 'exchange', {payload: proof(login), status: 409});
  assert.equal(calls, 0);
});

test('anonymous creation has an IP quota and an independent window for another client', async t => {
  const {app, advance} = await setup(t);
  for (let i = 0; i < 12; i++) await createTicket(app);
  assert.equal((await createTicket(app, {status: 429})).code, 'RATE_LIMITED');
  await createTicket(app, {remoteAddress: '192.0.2.13'});
  advance(60_000);
  await createTicket(app);
});

test('scan locks the approver, and concurrent exchange yields exactly one independent QR_WEB session', async t => {
  const {app, storage, advance} = await setup(t);
  const first = await register(app, 'first-owner');
  const other = await register(app, 'other-owner');
  assert.equal((await request(app, 'GET', '/auth/me', {token: first.token})).authMethod, 'PASSWORD');
  const login = await createTicket(app);
  const ticketBody = {ticket: login.ticket};
  await qr(app, 'scan', {payload: ticketBody, status: 401});
  const scanned = await qr(app, 'scan', {payload: ticketBody, token: first.token});
  assert.deepEqual(scanned, {state: 'SCANNED', confirmCode: login.confirmCode, expiresAt: login.expiresAt});
  assert.deepEqual(await qr(app, 'scan', {payload: ticketBody, token: first.token}), scanned);
  for (const action of ['scan', 'confirm', 'reject']) {
    const error = await qr(app, action, {payload: ticketBody, token: other.token, status: 409});
    assert.equal(error.code, 'QR_SCANNER_CONFLICT');
  }
  assert.equal((await qr(app, 'poll', {payload: proof(login)})).scannedByNickname, 'first-owner');
  const confirmed = await qr(app, 'confirm', {payload: ticketBody, token: first.token});
  assert.deepEqual(confirmed, {ok: true, state: 'CONFIRMED', confirmCode: login.confirmCode});
  await qr(app, 'scan', {payload: ticketBody, token: first.token, status: 409});

  const replies = await Promise.all(Array.from({length: 2}, () => inject(app, 'POST', '/auth/qr/exchange', {payload: proof(login)})));
  assert.deepEqual(replies.map(result => result.statusCode).sort(), [200, 409]);
  const web = replies.find(result => result.statusCode === 200).json();
  assert.equal(web.authMethod, 'QR_WEB');
  assert.deepEqual(web.user, first.user);
  assert.notEqual(web.token, first.token);
  const issued = storage.database.prepare("SELECT token_hash FROM user_sessions WHERE auth_method = 'QR_WEB'").all();
  assert.deepEqual(issued.map(row => row.token_hash), [digest(web.token)]);
  assert.equal((await request(app, 'GET', '/auth/me', {token: web.token})).authMethod, 'QR_WEB');
  const next = await createTicket(app);
  await qr(app, 'confirm', {payload: {ticket: next.ticket}, token: web.token, status: 403});
  advance(120_000);
  assert.deepEqual(await qr(app, 'poll', {payload: proof(login)}), {
    state: 'CONFIRMED', confirmCode: login.confirmCode, expiresAt: login.expiresAt, consumed: true, scannedByNickname: 'first-owner'
  });
  assert.equal((await qr(app, 'exchange', {payload: proof(login), status: 409})).code, 'QR_ALREADY_CONSUMED');
});

test('direct decisions lock an unscanned ticket, with a fixed 120 second expiry and terminal rejection', async t => {
  const {app, advance} = await setup(t);
  const approver = await register(app, 'direct-owner');
  const rejected = await createTicket(app);
  await qr(app, 'reject', {payload: {ticket: rejected.ticket}, token: approver.token});
  assert.equal((await qr(app, 'poll', {payload: proof(rejected)})).state, 'REJECTED');
  await qr(app, 'confirm', {payload: {ticket: rejected.ticket}, token: approver.token, status: 409});
  await qr(app, 'exchange', {payload: proof(rejected), status: 409});

  const login = await createTicket(app);
  const neverScanned = await createTicket(app);
  advance(119_999);
  assert.equal((await qr(app, 'confirm', {payload: {ticket: login.ticket}, token: approver.token})).state, 'CONFIRMED');
  assert.equal((await qr(app, 'poll', {payload: proof(login)})).expiresAt, login.expiresAt);
  advance(1);
  assert.equal((await qr(app, 'poll', {payload: proof(login)})).state, 'EXPIRED');
  await qr(app, 'exchange', {payload: proof(login), status: 410});
  await qr(app, 'scan', {payload: {ticket: neverScanned.ticket}, token: approver.token, status: 410});
  await qr(app, 'confirm', {payload: {ticket: neverScanned.ticket}, token: approver.token, status: 410});
});

test('an unsuccessful session insert rolls back QR redemption and allows the browser to retry', async t => {
  const {app, storage} = await setup(t);
  const approver = await register(app, 'transaction-owner');
  const login = await createTicket(app);
  await qr(app, 'confirm', {payload: {ticket: login.ticket}, token: approver.token});
  storage.database.exec(`CREATE TRIGGER reject_web_session BEFORE INSERT ON user_sessions
    WHEN new.auth_method = 'QR_WEB' BEGIN SELECT RAISE(ABORT, 'fixture insert failure'); END`);
  assert.equal((await qr(app, 'exchange', {payload: proof(login), status: 500})).code, 'INTERNAL_ERROR');
  assert.equal((await qr(app, 'poll', {payload: proof(login)})).consumed, false);
  storage.database.exec('DROP TRIGGER reject_web_session');
  assert.equal((await qr(app, 'exchange', {payload: proof(login)})).authMethod, 'QR_WEB');
});

test('WeChat credentials require a verified mini-program session for authorization and demos stay excluded', async t => {
  const {app} = await setup(t, {env: WECHAT_ENV, fetchImpl: async url => {
    if (url.pathname === '/sns/jscode2session') return Response.json({openid: 'fixture-openid'});
    return Response.json({errcode: 48001});
  }});
  const local = await register(app, 'local-owner');
  const demo = await request(app, 'POST', '/auth/demo');
  const mini = await request(app, 'POST', '/auth/wechat', {payload: {code: 'fixture-code'}});
  assert.equal((await request(app, 'GET', '/auth/me', {token: mini.token})).authMethod, 'WECHAT_MINI');
  assert.equal((await request(app, 'GET', '/auth/me', {token: demo.token})).authMethod, 'DEMO');
  const login = await createTicket(app);
  const payload = {ticket: login.ticket};
  for (const action of ['scan', 'confirm', 'reject']) {
    assert.equal((await qr(app, action, {payload, token: local.token, status: 403})).code, 'QR_MINI_SESSION_REQUIRED');
    assert.equal((await qr(app, action, {payload, token: demo.token, status: 403})).code, 'DEMO_QR_FORBIDDEN');
  }
  await qr(app, 'scan', {payload, token: mini.token});
  await qr(app, 'confirm', {payload, token: mini.token});
  const {user: updated} = await request(app, 'PUT', '/auth/profile', {
    token: mini.token, payload: {nickname: '小芽', avatarDataUrl: `data:image/png;base64,${PNG.toString('base64')}`}
  });
  assert.deepEqual(updated, {...mini.user, nickname: '小芽', avatarUrl: `/api/v1/auth/avatar/${mini.user.id}?v=${digest(PNG)}`});
  assert.deepEqual((await qr(app, 'exchange', {payload: proof(login)})).user, updated);
});

test('stable_token is shared by concurrent creations and refreshes exactly five minutes early', async t => {
  const stableCalls = [];
  const imageCalls = [];
  const {app, advance} = await setup(t, {env: {...WECHAT_ENV, SPROUTSYNC_WECHAT_QR_ENV_VERSION: 'develop'},
    fetchImpl: async (url, options) => {
      if (url.pathname === '/cgi-bin/stable_token') {
        stableCalls.push({url, options});
        await delay(10);
        return Response.json({access_token: `fixture-token-${stableCalls.length}`, expires_in: 7200});
      }
      imageCalls.push({url, options});
      return new Response(PNG, {headers: {'content-type': 'image/png'}});
    }
  });
  const [first, second] = await Promise.all([createTicket(app), createTicket(app)]);
  assert.equal(stableCalls.length, 1);
  assert.equal(imageCalls.length, 2);
  assert.equal(stableCalls[0].url.href, 'https://api.weixin.qq.com/cgi-bin/stable_token');
  assert.equal(stableCalls[0].options.method, 'POST');
  assert.equal(stableCalls[0].options.redirect, 'error');
  assert.deepEqual(JSON.parse(stableCalls[0].options.body), {
    grant_type: 'client_credential', appid: WECHAT_ENV.SPROUTSYNC_WECHAT_APPID,
    secret: WECHAT_ENV.SPROUTSYNC_WECHAT_SECRET, force_refresh: false
  });
  assert.deepEqual(imageCalls.map(call => JSON.parse(call.options.body).scene).sort(), [first.ticket, second.ticket].sort());
  for (const {url, options} of imageCalls) {
    assert.equal(url.origin + url.pathname, 'https://api.weixin.qq.com/wxa/getwxacodeunlimit');
    assert.equal(url.searchParams.get('access_token'), 'fixture-token-1');
    assert.equal(options.method, 'POST');
    const {scene, ...body} = JSON.parse(options.body);
    assert.match(scene, /^[0-9a-f]{32}$/);
    assert.deepEqual(body, {page: 'pages/qr-confirm/qr-confirm', env_version: 'develop', check_path: false, width: 280});
  }
  assert.equal(first.wxacodeDataUrl, `data:image/png;base64,${PNG.toString('base64')}`);
  assert.equal(second.wxacodeDataUrl, first.wxacodeDataUrl);
  await qr(app, 'poll', {payload: proof(first)});
  assert.equal(imageCalls.length, 2);

  advance((7200 - 300) * 1000 - 1);
  await createTicket(app);
  assert.equal(stableCalls.length, 1);
  advance(1);
  await createTicket(app);
  assert.equal(stableCalls.length, 2);
  assert.equal(imageCalls.at(-1).url.searchParams.get('access_token'), 'fixture-token-2');
  assert.equal(loadConfig({}).wechatQrEnvVersion, 'trial');
  assert.equal(loadConfig({SPROUTSYNC_WECHAT_QR_ENV_VERSION: 'release'}).wechatQrEnvVersion, 'release');
  assert.throws(() => loadConfig({SPROUTSYNC_WECHAT_QR_ENV_VERSION: 'invalid'}), /SPROUTSYNC_WECHAT_QR_ENV_VERSION/);
});

test('JSON errors from stable_token and wxacode fall back without exposing secrets or retrying image generation in poll', async t => {
  let stableCalls = 0;
  let imageCalls = 0;
  const {app} = await setup(t, {env: WECHAT_ENV, fetchImpl: async (url, {body}) => {
    if (url.pathname === '/cgi-bin/stable_token') {
      stableCalls++;
      if (stableCalls === 1) return Response.json({errcode: 40125, errmsg: 'fixture-appsecret'});
      return Response.json({access_token: `fixture-token-${stableCalls}`, expires_in: 7200});
    }
    imageCalls++;
    assert.equal(JSON.parse(body).env_version, 'trial');
    if (imageCalls === 1) return Response.json({errcode: 40001, errmsg: 'fixture-token-2'});
    return new Response(PNG, {headers: {'content-type': 'image/png'}});
  }});
  const stableFailure = await createTicket(app);
  assert.equal(stableFailure.wxacodeDataUrl, null);
  assert.equal(imageCalls, 0);
  const imageFailure = await createTicket(app);
  assert.equal(imageFailure.wxacodeDataUrl, null);
  assert.doesNotMatch(JSON.stringify([stableFailure, imageFailure]), /fixture-appsecret|fixture-token/);
  await qr(app, 'poll', {payload: proof(imageFailure)});
  await qr(app, 'poll', {payload: proof(imageFailure)});
  assert.equal(stableCalls, 2);
  assert.equal(imageCalls, 1);
  assert.match((await createTicket(app)).wxacodeDataUrl, /^data:image\/png;base64,/);
  assert.equal(stableCalls, 3);
  assert.equal(imageCalls, 2);
});

test('timeout while generating the official code leaves the plain QR ticket usable', async t => {
  const deadlines = [];
  let aborted = false;
  const {app} = await setup(t, {env: WECHAT_ENV,
    timeoutSignal: ms => { deadlines.push(ms); return AbortSignal.timeout(30); },
    fetchImpl: async (url, {signal}) => {
      if (url.pathname === '/cgi-bin/stable_token') return Response.json({access_token: 'fixture-token', expires_in: 7200});
      await delay(1000, null, {signal}).catch(error => { aborted = error.code === 'ABORT_ERR'; throw error; });
      return new Response(PNG, {headers: {'content-type': 'image/png'}});
    }
  });
  const login = await createTicket(app);
  assert.deepEqual(deadlines, [5000]);
  assert.equal(aborted, true);
  assert.equal(login.wxacodeDataUrl, null);
  assert.equal((await qr(app, 'poll', {payload: proof(login)})).state, 'PENDING');
});

function saveObservation(storage, {source, nodeId, kind = 'telemetry', seq, age = 0, data, quality = {}}) {
  storage.saveValidMessage(`sproutsync/v1/${kind}/${nodeId}`, {
    schemaVersion: 1, kind, source, senderId: nodeId, bootId: `${source}-${nodeId}-boot`, seq, uptimeMs: seq * 1000,
    quality, data
  }, NOW - age);
}

test('console verifies ownership on every request and isolates live readings, alerts, and history by chamber source', async t => {
  const transport = new EventEmitter();
  transport.subscribe = (topics, callback) => {
    callback(null, Object.entries(INBOUND_SUBSCRIPTIONS).map(([topic, grant]) => ({topic, qos: grant.qos})));
  };
  transport.end = (_force, _options, callback) => callback?.();
  const {app, storage} = await setup(t, {mqttClientFactory: () => transport});
  transport.emit('connect');

  saveObservation(storage, {source: 'REAL', nodeId: 'A', seq: 1, age: 4000, data: {lux: 1500, soilMoisturePct: null},
    quality: {lux: 'ok', soil: 'not_installed'}});
  saveObservation(storage, {source: 'REAL', nodeId: 'B', seq: 1, age: 4000, data: {feedbackLux: 2800}, quality: {feedbackLux: 'ok'}});
  saveObservation(storage, {source: 'REAL', nodeId: 'B', kind: 'state', seq: 2, age: 3000,
    data: {safetyMode: 'FAULT', faultCode: 'FIXTURE_FAULT'}});
  saveObservation(storage, {source: 'REAL', nodeId: 'C', kind: 'state', seq: 1, age: 2500,
    data: {coverState: 'OPEN'}, quality: {imu: 'ok'}});
  saveObservation(storage, {source: 'REAL', nodeId: 'B', kind: 'event', seq: 3, age: 8 * 86_400_000, data: {eventCode: 'OLDER_REAL'}});
  for (let seq = 4; seq <= 16; seq++) {
    saveObservation(storage, {source: 'REAL', nodeId: 'B', kind: 'event', seq, age: 2000 - seq, data: {eventCode: 'REAL_EVENT'}});
  }
  saveObservation(storage, {source: 'SIM', nodeId: 'A', seq: 1, age: 3000, data: {lux: 350}, quality: {lux: 'invalid'}});
  saveObservation(storage, {source: 'SIM', nodeId: 'B', seq: 1, age: 35_000, data: {feedbackLux: 120}, quality: {feedbackLux: 'ok'}});
  saveObservation(storage, {source: 'SIM', nodeId: 'B', kind: 'event', seq: 2, age: 2000, data: {eventCode: 'SIM_EVENT'}});

  await request(app, 'GET', '/console/overview', {status: 401});
  await request(app, 'GET', '/console/history', {status: 401});
  const mini = await register(app, 'real-owner');
  const login = await createTicket(app);
  await qr(app, 'confirm', {payload: {ticket: login.ticket}, token: mini.token});
  const {token, user} = await qr(app, 'exchange', {payload: proof(login)});
  const initial = await request(app, 'GET', '/console/overview', {token});
  assert.deepEqual(initial, {accessState: 'BINDING_REQUIRED', user, authMethod: 'QR_WEB', chamber: null,
    plant: null, careProfile: initial.careProfile, health: null, devices: null, alerts: [], analytics7d: null, recentEvents: []});
  assert.deepEqual(await request(app, 'GET', '/console/history?days=30', {token}),
    {accessState: 'BINDING_REQUIRED', analytics: null, events: []});

  const bound = await request(app, 'POST', '/chambers/bind', {token: mini.token,
    payload: {method: 'code', payload: 'SS-CHAMBER-B01', claimCode: 'SPROUT-B01', plantName: '共享植物'}});
  const real = await request(app, 'GET', '/console/overview?source=SIM', {token});
  assert.equal(real.accessState, 'READY');
  assert.deepEqual(real.chamber, bound.chamber);
  assert.deepEqual(real.plant, bound.plant);
  assert.deepEqual(real.health, {ok: true, mqttConnected: true, subscriptionsReady: true, commandHandling: 'enabled'});
  assert.equal(real.devices.A.latestTelemetry.lux, 1500);
  assert.equal(real.devices.A.latestTelemetry.seq, 1);
  assert.equal(real.devices.A.latestTelemetry.bootId, 'REAL-A-boot');
  assert.equal(real.devices.A.latestTelemetry.receivedAt, iso(NOW - 4000));
  assert.equal(real.devices.A.observedFresh, true);
  assert.equal(real.devices.A.quality.soil, 'not_installed');
  assert.equal(real.devices.B.currentState.data.safetyMode, 'FAULT');
  assert.equal(real.devices.C.currentState.data.coverState, 'OPEN');
  assert.equal(real.devices.C.observedFresh, true);
  assert.ok(real.alerts.some(item => item.node === 'B' && item.level === 'danger' && item.code === 'DEVICE_FAULT'));
  assert.ok(real.alerts.some(item => item.node === 'C' && item.code === 'COVER_OPEN'));
  assert.ok(real.alerts.some(item => item.node === 'A' && item.level === 'info' && item.code === 'SENSOR_NOT_INSTALLED'));
  assert.equal(real.analytics7d.days, 7);
  assert.equal(real.analytics7d.daily.at(-1).lux, 1500);
  assert.equal(real.recentEvents.length, 12);
  assert.ok(real.recentEvents.every(item => item.source === 'REAL' && item.kind !== 'telemetry'));
  assert.deepEqual(real.recentEvents.map(row => row.receivedAt), real.recentEvents.map(row => row.receivedAt).sort().reverse());

  saveObservation(storage, {source: 'REAL', nodeId: 'C', kind: 'state', seq: 2, age: 1000,
    data: {coverState: 'UNKNOWN'}, quality: {imu: 'ok'}});
  const next = await request(app, 'GET', '/console/overview', {token});
  assert.ok(next.alerts.some(item => item.node === 'C' && item.code === 'COVER_UNKNOWN'));
  assert.ok(!next.alerts.some(item => item.code === 'COVER_OPEN'));

  for (const days of [7, 30]) {
    const history = await request(app, 'GET', `/console/history?days=${days}&limit=30&source=SIM`, {token});
    assert.equal(history.analytics.days, days);
    assert.equal(history.source, 'REAL');
    assert.ok(history.events.every(item => item.source === 'REAL'));
    assert.ok(history.events.some(item => item.kind === 'telemetry' && item.data.lux === 1500));
    assert.ok(history.events.some(item => item.kind === 'state' && item.data.coverState === 'OPEN'));
    assert.equal(history.events.some(item => item.eventCode === 'OLDER_REAL'), days === 30);
  }
  assert.equal((await request(app, 'GET', '/console/history?limit=2', {token})).events.length, 2);
  await request(app, 'GET', '/console/history?days=8', {token, status: 400});

  const simUser = await register(app, 'sim-owner');
  await request(app, 'POST', '/chambers/bind', {token: simUser.token, payload: {method: 'code', payload: 'SS-DEMO-B01'}});
  const sim = await request(app, 'GET', '/console/overview?source=REAL', {token: simUser.token});
  assert.equal(sim.chamber.source, 'SIM');
  assert.equal(sim.devices.A.latestTelemetry.lux, 350);
  assert.equal(sim.devices.B.observedFresh, false);
  assert.equal(sim.devices.C.currentState, null);
  assert.ok(sim.alerts.some(item => item.node === 'C' && item.code === 'NODE_UNREPORTED'));
  assert.ok(sim.alerts.some(item => item.node === 'B' && item.code === 'NODE_STALE'));
  assert.ok(sim.alerts.some(item => item.node === 'A' && item.code === 'SENSOR_QUALITY'));
  assert.equal(sim.analytics7d.daily.at(-1).lux, 120);
  assert.ok(sim.recentEvents.some(item => item.eventCode === 'SIM_EVENT'));
  const simHistory = await request(app, 'GET', '/console/history', {token: simUser.token});
  assert.ok(simHistory.events.every(item => item.source === 'SIM'));

  await request(app, 'POST', '/chambers/unbind', {token: mini.token, payload: {bindingRevision: bound.chamber.bindingRevision}});
  const unbound = await request(app, 'GET', '/console/overview', {token});
  assert.deepEqual(unbound, {...initial, plant: bound.plant});
  assert.deepEqual(await request(app, 'GET', '/console/history', {token}),
    {accessState: 'BINDING_REQUIRED', analytics: null, events: []});
});

test('production rejects demo console access even when demo sign-in is enabled and never accepts password QR approval', async t => {
  const {app} = await setup(t, {env: {NODE_ENV: 'production', SPROUTSYNC_ALLOW_DEMO_AUTH: 'true'}});
  const demo = await request(app, 'POST', '/auth/demo');
  await request(app, 'POST', '/chambers/bind', {token: demo.token, payload: {method: 'code', payload: 'SS-DEMO-B01'}});
  for (const path of ['/console/overview', '/console/history']) {
    assert.equal((await request(app, 'GET', path, {token: demo.token, status: 403})).code, 'DEMO_CONSOLE_FORBIDDEN');
  }
  const regular = await register(app, 'production-password');
  const login = await createTicket(app);
  await qr(app, 'confirm', {payload: {ticket: login.ticket}, token: regular.token, status: 403});
  assert.equal((await request(app, 'GET', '/console/overview', {token: regular.token})).accessState, 'BINDING_REQUIRED');
});

test('an opted-in development demo can read its bound SIM console', async t => {
  const {app} = await setup(t, {env: {SPROUTSYNC_ALLOW_DEMO_AUTH: 'true'}});
  const demo = await request(app, 'POST', '/auth/demo');
  await request(app, 'POST', '/chambers/bind', {token: demo.token, payload: {method: 'code', payload: 'SS-DEMO-B01'}});
  const overview = await request(app, 'GET', '/console/overview', {token: demo.token});
  assert.equal(overview.authMethod, 'DEMO');
  assert.equal(overview.accessState, 'READY');
  assert.equal(overview.chamber.source, 'SIM');
  assert.ok(overview.alerts.every(item => item.code === 'NODE_UNREPORTED'));
});

test('a demo token issued before disabling demo login gets an explicit denial on the new routes', async t => {
  const {app, storage} = await setup(t, {env: {NODE_ENV: 'production'}});
  const token = 'D'.repeat(43);
  storage.database.prepare(`INSERT INTO users (id, nickname, is_demo, created_at, updated_at)
    VALUES ('previous-demo', 'previous demo', 1, ?, ?)`).run(iso(), iso());
  storage.database.prepare(`INSERT INTO user_sessions (token_hash, user_id, created_at, expires_at, auth_method)
    VALUES (?, 'previous-demo', ?, ?, 'DEMO')`).run(digest(token), iso(), iso(NOW + 60_000));
  await request(app, 'GET', '/auth/me', {token, status: 401});
  assert.deepEqual(await request(app, 'PUT', '/auth/profile', {token, payload: {nickname: '不应保存'}, status: 403}),
    {code: 'DEMO_PROFILE_FORBIDDEN', error: '演示账号不支持修改头像与昵称'});
  assert.equal((await request(app, 'GET', '/console/overview', {token, status: 403})).code, 'DEMO_CONSOLE_FORBIDDEN');
  const login = await createTicket(app);
  assert.equal((await qr(app, 'scan', {token, payload: {ticket: login.ticket}, status: 403})).code, 'DEMO_QR_FORBIDDEN');
});
