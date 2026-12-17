import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, rmSync, rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../src/app.mjs';
import {loadConfig} from '../src/config.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';

const NOW = Date.parse('2026-12-13T12:00:00.000Z');
const PASSWORD = 'sample-password';
const REAL_CODE = 'SS-CHAMBER-B01';
const SIM_CODE = 'SS-DEMO-B01';
const PNG_AVATAR = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aOoAAAAASUVORK5CYII=', 'base64');
const DEFAULT_VALUES = {luxLowThreshold: 2000, soilDryThresholdPct: 30, waterDurationSec: 5, waterCooldownSec: 60};
const ADJUSTED_VALUES = {luxLowThreshold: 2500, soilDryThresholdPct: 40, waterDurationSec: 17, waterCooldownSec: 180};
const noFetch = async () => assert.fail('unexpected upstream fetch');

async function setup(t, {env = {}, fetchImpl = noFetch, timeoutSignal} = {}) {
  let time = NOW;
  const storage = new SqliteStorage(':memory:');
  const app = await createApp({storage, config: loadConfig(env), startMqtt: false, fetchImpl, timeoutSignal, clock: () => time});
  t.after(() => app.close());
  return {app, storage, advance: ms => { time += ms; }};
}

function inject(app, method, path, {token, payload, headers = {}} = {}) {
  return app.inject({method, url: `/api/v1${path}`, payload,
    headers: {...headers, ...(token ? {authorization: `Bearer ${token}`} : {})}});
}

async function request(app, method, path, {status = 200, ...options} = {}) {
  const response = await inject(app, method, path, options);
  assert.equal(response.statusCode, status, `${method} ${path}: ${response.body}`);
  return response.json();
}

const register = (app, login, nickname) => request(app, 'POST', '/auth/register', {
  status: 201, payload: {login, password: PASSWORD, nickname}
});

const updateProfile = (app, token, payload, status = 200) => request(app, 'PUT', '/auth/profile', {token, payload, status});
const imageDataUrl = (format, bytes) => `data:image/${format};base64,${bytes.toString('base64')}`;
const bind = (app, token, payload, status = 200) => request(app, 'POST', '/chambers/bind', {token, payload, status});
const unbind = (app, token, bindingRevision, status = 200) => request(app, 'POST', '/chambers/unbind', {
  token, status, payload: {bindingRevision}
});

test('register normalizes login, stores only password and token verifiers, and supports login and revocation', async t => {
  const {app, storage} = await setup(t);
  const account = await register(app, '  GreenThumb  ', ' 园艺师 ');
  assert.match(account.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(account.expiresAt, '2026-12-14T12:00:00.000Z');
  assert.deepEqual(account.user, {
    id: account.user.id, login: 'greenthumb', nickname: '园艺师', isDemo: false, wechatBound: false, avatarUrl: null
  });
  const row = storage.database.prepare('SELECT * FROM users WHERE id = ?').get(account.user.id);
  const record = JSON.parse(row.password_record);
  assert.equal(record.version, 1);
  assert.equal(record.algorithm, 'scrypt');
  assert.equal(record.N, 2 ** 15);
  assert.match(record.salt, /^[a-f0-9]{32}$/);
  assert.match(record.hash, /^[a-f0-9]{64}$/);
  assert.ok(!row.password_record.includes(PASSWORD));
  const tokenHash = createHash('sha256').update(account.token).digest('hex');
  assert.equal(storage.database.prepare('SELECT token_hash FROM user_sessions').get().token_hash, tokenHash);
  const another = await register(app, 'second-user');
  const anotherRecord = storage.database.prepare('SELECT password_record FROM users WHERE id = ?').get(another.user.id);
  assert.notEqual(JSON.parse(anotherRecord.password_record).salt, record.salt);

  assert.equal((await request(app, 'POST', '/auth/register', {
    status: 409, payload: {login: 'GREENTHUMB', password: PASSWORD}
  })).code, 'LOGIN_TAKEN');
  for (const login of ['greenthumb', 'nonexistent']) {
    assert.equal((await request(app, 'POST', '/auth/login', {
      status: 401, payload: {login, password: 'invalid-password'}
    })).code, 'INVALID_CREDENTIALS');
  }
  const loggedIn = await request(app, 'POST', '/auth/login', {payload: {login: ' GreenTHUMB ', password: PASSWORD}});
  assert.deepEqual(loggedIn.user, account.user);
  assert.notEqual(loggedIn.token, account.token);
  const me = await request(app, 'GET', '/auth/me', {token: account.token});
  assert.deepEqual(me.user, account.user);
  assert.equal(me.chamber, null);
  assert.equal(me.plant, null);
  assert.deepEqual(me.careProfile.values, DEFAULT_VALUES);
  assert.deepEqual(await request(app, 'POST', '/auth/logout', {token: account.token}), {ok: true});
  assert.equal(storage.database.prepare('SELECT revoked_at FROM user_sessions WHERE token_hash = ?').get(tokenHash).revoked_at,
    new Date(NOW).toISOString());
  await request(app, 'GET', '/auth/me', {token: account.token, status: 401});
  assert.equal((await request(app, 'GET', '/auth/me', {token: loggedIn.token})).user.id, account.user.id);
});

test('protected routes require Bearer, sessions expire at the boundary, and credentials validate raw JSON types', async t => {
  const {app, advance} = await setup(t);
  const {token} = await register(app, 'expiry-user');
  const rejected = await inject(app, 'GET', '/auth/me');
  assert.equal(rejected.statusCode, 401);
  assert.equal(rejected.headers['www-authenticate'], 'Bearer');
  for (const [method, path] of [
    ['POST', '/auth/logout'], ['PUT', '/auth/profile'], ['POST', '/chambers/bind'], ['GET', '/chambers/current'], ['POST', '/chambers/unbind'],
    ['PUT', '/plants/current'], ['GET', '/care-profile'], ['PUT', '/care-profile'], ['POST', '/care-profile/reset']
  ]) await request(app, method, path, {status: 401});

  for (const payload of [
    {login: ' x ', password: PASSWORD}, {login: 'numeric-password', password: 123456},
    {login: 'short-password', password: '12345'}, {login: 'long-password', password: '🌱'.repeat(73)}
  ]) await request(app, 'POST', '/auth/register', {payload, status: 400});

  advance(24 * 60 * 60_000 - 1);
  await request(app, 'GET', '/auth/me', {token});
  advance(1);
  await request(app, 'GET', '/auth/me', {token, status: 401});
  await request(app, 'POST', '/auth/logout', {token, status: 401});
  await request(app, 'GET', '/auth/me', {token: 'x'.repeat(43), status: 401});
});

test('profile requires a JSON object with supported fields and validates the trimmed nickname', async t => {
  const {app} = await setup(t);
  const {token, user} = await register(app, 'profile-nickname');
  const nickname = '🌱'.repeat(40);
  const renamed = await updateProfile(app, token, {nickname: `  ${nickname} \n`});
  assert.deepEqual(renamed.user, {...user, nickname});
  const headers = {'content-type': 'application/json'};
  for (const payload of [
    undefined, 'null', '[]', '"nickname"', '42', '{', {},
    {nickname: null}, {nickname: false}, {avatarDataUrl: []}, {avatarDataUrl: 7}, {id: user.id, nickname: 'other'}
  ]) {
    const response = await inject(app, 'PUT', '/auth/profile', {token, payload, headers});
    assert.equal(response.statusCode, 400, response.body);
    assert.equal(response.json().code, 'INVALID_REQUEST');
  }
  for (const nickname of ['', ' \t ', '🌱'.repeat(41)]) {
    assert.equal((await updateProfile(app, token, {nickname}, 400)).code, 'INVALID_NICKNAME');
  }
  assert.deepEqual((await request(app, 'GET', '/auth/me', {token})).user, renamed.user);
});

test('avatar uploads are versioned, served as public image bytes, and can be cleared', async t => {
  const {app, storage} = await setup(t);
  const {token, user} = await register(app, 'avatar-owner');
  const avatarPath = `/auth/avatar/${user.id}`;
  await request(app, 'GET', avatarPath, {status: 404});
  await request(app, 'GET', '/auth/avatar/missing-user', {status: 404});
  const jpeg = Buffer.from('ffd8ffe0', 'hex');
  const webp = Buffer.from('524946460400000057454250', 'hex');
  let avatarUrl;
  for (const [format, bytes, mime] of [
    ['png', PNG_AVATAR, 'image/png'], ['jpeg', jpeg, 'image/jpeg'], ['jpg', jpeg, 'image/jpeg'], ['webp', webp, 'image/webp']
  ]) {
    const updated = await updateProfile(app, token, {avatarDataUrl: imageDataUrl(format, bytes)});
    const hash = createHash('sha256').update(bytes).digest('hex');
    avatarUrl = `/api/v1${avatarPath}?v=${hash}`;
    assert.deepEqual(updated.user, {...user, avatarUrl});
    const stored = storage.database.prepare('SELECT avatar_mime, avatar_bytes, avatar_hash FROM users WHERE id = ?').get(user.id);
    assert.deepEqual({...stored, avatar_bytes: Buffer.from(stored.avatar_bytes)},
      {avatar_mime: mime, avatar_bytes: bytes, avatar_hash: hash});

    const response = await app.inject({method: 'GET', url: avatarUrl});
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['content-type'], mime);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['cache-control'], 'public, max-age=3600');
    assert.deepEqual(response.rawPayload, bytes);
  }
  const renamed = await updateProfile(app, token, {nickname: '新昵称'});
  assert.deepEqual(renamed.user, {...user, nickname: '新昵称', avatarUrl});
  assert.deepEqual((await request(app, 'GET', '/auth/me', {token})).user, renamed.user);
  const login = await request(app, 'POST', '/auth/login', {payload: {login: user.login, password: PASSWORD}});
  assert.deepEqual(login.user, renamed.user);
  const cleared = await updateProfile(app, token, {avatarDataUrl: null});
  assert.deepEqual(cleared.user, {...renamed.user, avatarUrl: null});
  const stored = storage.database.prepare('SELECT avatar_mime, avatar_bytes, avatar_hash FROM users WHERE id = ?').get(user.id);
  assert.deepEqual({...stored}, {avatar_mime: null, avatar_bytes: null, avatar_hash: null});
  assert.equal((await app.inject({method: 'GET', url: avatarUrl})).statusCode, 404);
});

test('avatar validation rejects invalid Base64, media signatures and excess decoded bytes without updating the profile', async t => {
  const {app} = await setup(t);
  const {token} = await register(app, 'avatar-validation');
  const sizeLimit = 262_144;
  const atLimit = Buffer.alloc(sizeLimit);
  PNG_AVATAR.copy(atLimit);
  const accepted = await updateProfile(app, token, {avatarDataUrl: imageDataUrl('png', atLimit), nickname: '小芽'});
  const encoded = PNG_AVATAR.toString('base64');
  for (const avatarDataUrl of [
    '',
    'https://example.com/avatar.png',
    imageDataUrl('svg+xml', Buffer.from('<svg/>')),
    imageDataUrl('png', Buffer.from('<html>avatar</html>')),
    imageDataUrl('jpeg', PNG_AVATAR),
    imageDataUrl('webp', Buffer.from('RIFF1234WAVE')),
    `data:image/png;base64,${encoded.slice(0, -1)}!`,
    `data:image/png;base64,${encoded.slice(0, -1)}`,
    imageDataUrl('png', Buffer.concat([atLimit, Buffer.alloc(1)]))
  ]) {
    assert.equal((await updateProfile(app, token, {avatarDataUrl, nickname: '不应保存'}, 400)).code, 'INVALID_AVATAR');
  }
  assert.deepEqual((await request(app, 'GET', '/auth/me', {token})).user, accepted.user);
});

test('password derivation has a process concurrency cap and login limits reset after the window', async t => {
  const {app, advance} = await setup(t);
  const responses = await Promise.all(Array.from({length: 8}, (_, index) => inject(app, 'POST', '/auth/register', {
    payload: {login: `parallel-${index}`, password: PASSWORD}
  })));
  assert.ok(responses.some(response => response.statusCode === 201));
  const busy = responses.filter(response => response.statusCode === 429);
  assert.ok(busy.length > 0);
  assert.ok(busy.every(response => response.json().code === 'AUTH_BUSY'));
  assert.ok(responses.every(response => [201, 429].includes(response.statusCode)));
  await register(app, 'slots-released');

  const payload = {login: 'SLOTS-RELEASED', password: 'wrong-password'};
  for (let count = 0; count < 6; count++) await request(app, 'POST', '/auth/login', {payload, status: 401});
  assert.equal((await request(app, 'POST', '/auth/login', {
    payload: {...payload, login: 'slots-released', password: PASSWORD}, status: 429
  })).code, 'RATE_LIMITED');
  advance(60_000);
  await request(app, 'POST', '/auth/login', {payload: {...payload, password: PASSWORD}});
});

test('WeChat without both settings returns 503 and demo can be disabled explicitly', async t => {
  let upstreamCalls = 0;
  const {app, storage} = await setup(t, {env: {SPROUTSYNC_WECHAT_APPID: 'mock-app', SPROUTSYNC_ALLOW_DEMO_AUTH: 'false'},
    fetchImpl: async () => { upstreamCalls++; return Response.json({openid: 'unexpected'}); }});
  assert.deepEqual(await request(app, 'POST', '/auth/wechat', {payload: {code: 'some-code'}, status: 503}),
    {error: '服务端尚未配置微信登录', code: 'WECHAT_NOT_CONFIGURED'});
  assert.equal((await request(app, 'POST', '/auth/demo', {status: 403})).code, 'DEMO_AUTH_DISABLED');
  assert.equal(upstreamCalls, 0);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM users').get().n, 0);
  assert.equal(loadConfig({NODE_ENV: 'production'}).allowDemoAuth, false);
});

test('WeChat exchanges fresh codes for one app-scoped user and hides provider errors and credentials', async t => {
  const calls = [];
  const {app, storage} = await setup(t, {
    env: {SPROUTSYNC_WECHAT_APPID: 'mock-app', SPROUTSYNC_WECHAT_SECRET: 'mock-secret'},
    fetchImpl: async (url, options) => {
      const code = url.searchParams.get('js_code');
      calls.push({url, options});
      if (code === 'used-code') return Response.json({errcode: 40163, errmsg: 'mock-secret'});
      if (code === 'provider-error') return Response.json({errcode: 40125, errmsg: 'mock-secret'});
      if (code === 'network-error') throw new Error(`upstream ${url}`);
      return Response.json({openid: 'mock-openid', session_key: 'mock-session-key'});
    }
  });
  const first = await request(app, 'POST', '/auth/wechat', {payload: {code: 'first-code', nickname: '微信园艺师'}});
  assert.deepEqual(first.user, {id: first.user.id, login: null, nickname: '微信园艺师', isDemo: false,
    wechatBound: true, avatarUrl: null});
  const updated = await updateProfile(app, first.token, {nickname: ' 微信小芽 ', avatarDataUrl: imageDataUrl('png', PNG_AVATAR)});
  const hash = createHash('sha256').update(PNG_AVATAR).digest('hex');
  assert.deepEqual(updated.user, {...first.user, nickname: '微信小芽', avatarUrl: `/api/v1/auth/avatar/${first.user.id}?v=${hash}`});
  const second = await request(app, 'POST', '/auth/wechat', {payload: {code: 'fresh-code'}});
  assert.deepEqual(second.user, updated.user);
  assert.notEqual(second.token, first.token);
  assert.doesNotMatch(JSON.stringify(first), /mock-openid|mock-session-key|mock-secret/);
  assert.equal(calls[0].url.origin, 'https://api.weixin.qq.com');
  assert.equal(calls[0].url.pathname, '/sns/jscode2session');
  assert.deepEqual(Object.fromEntries(calls[0].url.searchParams), {
    appid: 'mock-app', secret: 'mock-secret', js_code: 'first-code', grant_type: 'authorization_code'
  });
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].options.method, 'GET');

  for (const [code, status, expected] of [
    ['used-code', 401, 'WECHAT_INVALID_CODE'], ['provider-error', 502, 'WECHAT_UPSTREAM_FAILED'],
    ['network-error', 502, 'WECHAT_UPSTREAM_FAILED']
  ]) {
    const body = await request(app, 'POST', '/auth/wechat', {payload: {code}, status});
    assert.equal(body.code, expected);
    assert.doesNotMatch(JSON.stringify(body), /mock-secret|mock-session-key|mock-openid/);
  }
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM users').get().n, 1);
});

test('a WeChat timeout returns a sanitized 502 without minting a session', async t => {
  const deadlines = [];
  const {app, storage} = await setup(t, {
    env: {SPROUTSYNC_WECHAT_APPID: 'mock-app', SPROUTSYNC_WECHAT_SECRET: 'mock-secret'},
    timeoutSignal: ms => { deadlines.push(ms); return AbortSignal.timeout(5); },
    fetchImpl: async (url, {signal}) => delay(1000, Response.json({openid: 'late-openid'}), {signal})
  });
  const body = await request(app, 'POST', '/auth/wechat', {payload: {code: 'slow-code'}, status: 502});
  assert.equal(body.code, 'WECHAT_UPSTREAM_FAILED');
  assert.deepEqual(deadlines, [5000]);
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM user_sessions').get().n, 0);
});

test('demo and regular accounts are isolated, and both can bind an available SIM chamber', async t => {
  const {app} = await setup(t);
  const headers = {'content-type': 'application/json'};
  const demoResponse = await app.inject({method: 'POST', url: '/api/v1/auth/demo', headers});
  assert.equal(demoResponse.statusCode, 200);
  const demo = demoResponse.json();
  assert.equal(demo.user.isDemo, true);
  assert.deepEqual(await updateProfile(app, demo.token, {nickname: '不应保存'}, 403),
    {code: 'DEMO_PROFILE_FORBIDDEN', error: '演示账号不支持修改头像与昵称'});
  assert.equal((await bind(app, demo.token, {method: 'code', payload: REAL_CODE, claimCode: 'SPROUT-B01'}, 403)).code,
    'DEMO_REAL_FORBIDDEN');
  const sim = await bind(app, demo.token, {method: 'code', payload: SIM_CODE, plantName: '试种', species: '蕨类'});
  assert.equal(sim.chamber.source, 'SIM');

  const formal = await register(app, 'regular-user');
  assert.deepEqual(await request(app, 'GET', '/chambers/current', {token: formal.token}), {chamber: null, plant: null});
  await bind(app, formal.token, {method: 'code', payload: SIM_CODE}, 409);
  await unbind(app, formal.token, sim.chamber.bindingRevision, 409);
  const logout = await app.inject({method: 'POST', url: '/api/v1/auth/logout',
    headers: {...headers, authorization: `Bearer ${demo.token}`}});
  assert.equal(logout.statusCode, 200);
  assert.deepEqual(logout.json(), {ok: true});
  const repeatedDemo = await request(app, 'POST', '/auth/demo');
  assert.equal(repeatedDemo.user.id, demo.user.id);
  const free = await unbind(app, repeatedDemo.token, sim.chamber.bindingRevision);
  assert.equal(free.plant.plantName, '试种');
  const available = await bind(app, formal.token, {method: 'code', payload: SIM_CODE});
  assert.equal(available.chamber.source, 'SIM');
  assert.equal(available.plant, null);
});

test('NFC UID, QR URI and manual code use the same binding, with a revision across transfers', async t => {
  const {app} = await setup(t, {env: {SPROUTSYNC_REAL_CHAMBER_NFC_UID: ' 04-aB:01:fE:12:00:80 '}});
  const {token} = await register(app, 'chamber-owner');
  await bind(app, token, {method: 'nfc', payload: '04AB01FE120081', claimCode: 'SPROUT-B01'}, 404);
  await bind(app, token, {method: 'nfc', payload: '04AB01FE120080', claimCode: 'wrong'}, 403);
  const first = await bind(app, token, {method: 'nfc', payload: '04:ab-01:FE:12-00:80', claimCode: 'SPROUT-B01',
    plantName: ' 雨芽 ', species: '龟背竹'});
  assert.deepEqual(first.chamber, {id: REAL_CODE, chamberCode: REAL_CODE, source: 'REAL', hubNode: 'B',
    bundledNodes: ['A', 'B', 'C'], nfcTagUid: '04AB01FE120080', boundAt: new Date(NOW).toISOString(), bindingRevision: 2});
  assert.deepEqual(first.plant, {plantName: '雨芽', species: '龟背竹', daysTogether: 1,
    plantedAt: new Date(NOW).toISOString(), updatedAt: new Date(NOW).toISOString()});
  await request(app, 'PUT', '/care-profile', {token, payload: {values: ADJUSTED_VALUES, expectedRevision: 1}});
  assert.deepEqual(await bind(app, token, {method: 'code', payload: REAL_CODE, plantName: '不应覆盖'}), first);
  await bind(app, token, {method: 'code', payload: SIM_CODE}, 409);
  assert.equal((await unbind(app, token, 1, 409)).code, 'CHAMBER_BINDING_CONFLICT');
  await unbind(app, token, first.chamber.bindingRevision);
  const qr = await bind(app, token, {method: 'qr', payload: `sproutsync://bind?chamber=${REAL_CODE}&claim=SPROUT-B01`});
  assert.equal(qr.chamber.chamberCode, REAL_CODE);
  assert.deepEqual(qr.plant, first.plant);
  await unbind(app, token, qr.chamber.bindingRevision);
  const next = await bind(app, token, {method: 'code', payload: SIM_CODE.toLowerCase()});
  assert.ok(next.chamber.bindingRevision > qr.chamber.bindingRevision);
  await unbind(app, token, qr.chamber.bindingRevision, 409);
  const me = await request(app, 'GET', '/auth/me', {token});
  assert.deepEqual(me.chamber, next.chamber);
  assert.deepEqual(me.plant, first.plant);
  assert.deepEqual(me.careProfile.values, ADJUSTED_VALUES);
});

test('concurrent REAL claims admit only one owner and roll back a failed plant creation', async t => {
  const {app, storage} = await setup(t, {env: {SPROUTSYNC_REAL_CHAMBER_CLAIM_CODE: 'fixture-claim'}});
  const left = await register(app, 'left-user');
  const right = await register(app, 'right-user');
  const payload = {method: 'code', payload: REAL_CODE, claimCode: 'fixture-claim', plantName: '实测档案'};
  storage.database.exec("CREATE TRIGGER fail_first_plant BEFORE INSERT ON plants BEGIN SELECT RAISE(ABORT, 'fixture failure'); END");
  await bind(app, left.token, payload, 500);
  const afterFailure = storage.database.prepare('SELECT owner_user_id, claim_expires_at FROM chambers WHERE source = ?').get('REAL');
  assert.equal(afterFailure.owner_user_id, null);
  assert.ok(Date.parse(afterFailure.claim_expires_at) > NOW);
  storage.database.exec('DROP TRIGGER fail_first_plant');

  const attempts = await Promise.all([left, right].map(user => inject(app, 'POST', '/chambers/bind', {token: user.token, payload})));
  assert.deepEqual(attempts.map(response => response.statusCode).sort(), [200, 409]);
  const order = attempts.findIndex(response => response.statusCode === 200);
  const winner = [left, right][order];
  const loser = [right, left][order];
  const binding = attempts[order].json();
  assert.equal(binding.plant.plantName, '实测档案');
  assert.doesNotMatch(JSON.stringify(binding), /fixture-claim|claimHash|ownerUserId/);
  assert.equal((await request(app, 'GET', '/auth/me', {token: loser.token})).plant, null);
  assert.deepEqual(await bind(app, winner.token, payload), binding);
  await unbind(app, winner.token, binding.chamber.bindingRevision);
  await bind(app, loser.token, payload, 403);
});

test('configured REAL claim expires, stays consumed across restart, and can be rotated', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'sproutsync-personal-'));
  const databasePath = join(directory, 'test.sqlite');
  let app;
  let time = NOW;
  t.after(async () => {
    await app?.close();
    rmSync(databasePath, {force: true});
    rmdirSync(directory);
  });
  async function start(claimCode) {
    await app?.close();
    app = await createApp({config: loadConfig({NODE_ENV: 'production', SPROUTSYNC_DB_PATH: databasePath,
      SPROUTSYNC_REAL_CHAMBER_CLAIM_CODE: claimCode}), fetchImpl: noFetch, startMqtt: false, clock: () => time});
  }
  await start('');
  const owner = await register(app, 'production-owner');
  const link = claimCode => ({method: 'code', payload: REAL_CODE, claimCode});
  await bind(app, owner.token, link('SPROUT-B01'), 403);

  await start('fixture-initial');
  time += 15 * 60_000;
  await start('fixture-initial');
  await bind(app, owner.token, link('fixture-initial'), 403);
  await start('fixture-rotated');
  await bind(app, owner.token, link('fixture-initial'), 403);
  const claimed = await bind(app, owner.token, link('fixture-rotated'));
  await unbind(app, owner.token, claimed.chamber.bindingRevision);
  await start('fixture-rotated');
  await bind(app, owner.token, link('fixture-rotated'), 403);
  await start('fixture-next');
  const next = await bind(app, owner.token, link('fixture-next'));
  assert.ok(next.chamber.bindingRevision > claimed.chamber.bindingRevision);
});

test('plants are owner-scoped and care profiles enforce raw types, safe limits, CAS writes and resets', async t => {
  const {app, storage, advance} = await setup(t);
  const {token, user} = await register(app, 'profile-owner');
  const initial = await request(app, 'GET', '/care-profile', {token});
  assert.deepEqual(initial, {
    values: DEFAULT_VALUES, defaults: DEFAULT_VALUES, revision: 1, applyMode: 'advisory_only', updatedAt: null,
    limits: {luxLowThreshold: {min: 50, max: 5000, step: 50}, soilDryThresholdPct: {min: 15, max: 60, step: 5},
      waterDurationSec: {min: 5, max: 60, step: 1}, waterCooldownSec: {min: 60, max: 600, step: 60}}
  });
  assert.equal(storage.database.prepare('SELECT count(*) AS n FROM care_profiles').get().n, 0);
  const firstPlant = await request(app, 'PUT', '/plants/current', {token, payload: {plantName: '花花', species: '薄荷'}});
  const other = await register(app, 'other-user');
  await request(app, 'PUT', '/plants/current', {token: other.token, payload: {plantName: '另一株', species: '蕨类'}});
  assert.deepEqual((await request(app, 'GET', '/auth/me', {token})).plant, firstPlant.plant);

  const save = (values, expectedRevision, status = 200) => request(app, 'PUT', '/care-profile', {
    token, status, payload: {values, expectedRevision}
  });
  for (const [field, value] of [
    ['luxLowThreshold', 49], ['luxLowThreshold', 75], ['luxLowThreshold', 5250], ['luxLowThreshold', '50'],
    ['soilDryThresholdPct', 13], ['soilDryThresholdPct', 56],
    ['waterDurationSec', 4], ['waterDurationSec', 5.5], ['waterDurationSec', 61], ['waterDurationSec', '15'], ['waterCooldownSec', 59], ['waterCooldownSec', 601],
    ['waterCooldownSec', '120'], ['waterDurationSec', true]
  ]) await save({...DEFAULT_VALUES, [field]: value}, 1, 400);
  await save(DEFAULT_VALUES, '1', 400);
  await save({luxLowThreshold: 2250}, 1, 400);

  const changed = await save(ADJUSTED_VALUES, 1);
  assert.deepEqual(changed, {...initial, values: ADJUSTED_VALUES, revision: 2, updatedAt: new Date(NOW).toISOString()});
  assert.deepEqual((await save(DEFAULT_VALUES, 1, 409)).current, changed);
  assert.throws(() => storage.database.prepare('UPDATE care_profiles SET water_duration_sec = 4 WHERE user_id = ?').run(user.id),
    /CHECK constraint failed/);
  assert.throws(() => storage.database.prepare('UPDATE care_profiles SET water_cooldown_sec = 61 WHERE user_id = ?').run(user.id),
    /CHECK constraint failed/);
  const reset = (payload, status = 200) => request(app, 'POST', '/care-profile/reset', {token, payload, status});
  await reset({field: 'revision', expectedRevision: 2}, 400);
  advance(5000);
  const one = await reset({field: 'waterDurationSec', expectedRevision: 2});
  assert.deepEqual(one.values, {...ADJUSTED_VALUES, waterDurationSec: 5});
  assert.equal(one.revision, 3);
  assert.deepEqual((await reset({expectedRevision: 2}, 409)).current, one);
  const all = await reset({expectedRevision: 3});
  assert.deepEqual(all.values, DEFAULT_VALUES);
  assert.equal(all.revision, 4);
  assert.deepEqual((await request(app, 'GET', '/auth/me', {token})).careProfile, all);
  assert.deepEqual(await request(app, 'GET', '/care-profile', {token: other.token}), initial);
});

test('care profiles persist 50 lx steps and reset the light threshold to 2000 lx', async t => {
  const {app} = await setup(t);
  const {token} = await register(app, 'light-profile');
  let expectedRevision = 1;
  for (const luxLowThreshold of [50, 100, 150, 2100, 2250, 5000]) {
    const values = {...DEFAULT_VALUES, luxLowThreshold};
    const saved = await request(app, 'PUT', '/care-profile', {token, payload: {values, expectedRevision}});
    assert.deepEqual(saved.values, values);
    assert.deepEqual(await request(app, 'GET', '/care-profile', {token}), saved);
    expectedRevision = saved.revision;
  }
  const reset = await request(app, 'POST', '/care-profile/reset', {token, payload: {field: 'luxLowThreshold', expectedRevision}});
  assert.equal(reset.values.luxLowThreshold, 2000);
});

test('plant companionship advances at China midnight and preserves plantedAt on rename', async t => {
  const {app, advance} = await setup(t);
  const plantedAt = '2026-12-13T15:59:59.000Z';
  advance(Date.parse(plantedAt) - NOW);
  const {token, user} = await register(app, 'plant-days');
  const {plant} = await request(app, 'PUT', '/plants/current', {token, payload: {plantName: '青芽', species: '绿萝'}});
  assert.deepEqual(plant, {plantName: '青芽', species: '绿萝', plantedAt, updatedAt: plantedAt, daysTogether: 1});
  await bind(app, token, {method: 'code', payload: SIM_CODE});

  advance(999);
  assert.deepEqual((await request(app, 'GET', '/chambers/current', {token})).plant, plant);
  advance(1);
  for (const path of ['/chambers/current', '/auth/me', '/console/overview']) {
    assert.deepEqual((await request(app, 'GET', path, {token})).plant, {...plant, daysTogether: 2});
  }
  const rename = {plantName: '新芽', species: '薄荷'};
  const renamed = await request(app, 'PUT', '/plants/current', {token, payload: rename});
  assert.deepEqual(renamed.plant, {...plant, ...rename, updatedAt: '2026-12-13T16:00:00.000Z', daysTogether: 2});

  advance(24 * 60 * 60_000);
  const fresh = await request(app, 'POST', '/auth/login', {payload: {login: user.login, password: PASSWORD}});
  assert.deepEqual((await request(app, 'GET', '/auth/me', {token: fresh.token})).plant, {...renamed.plant, daysTogether: 3});
});

test('AI loads only the authenticated plant and rules, and caches advice per identity and rule revision', async t => {
  const sent = [];
  const modelAdvice = {whisper: '观察今日光照', cards: ['light', 'water', 'guard'].map(key => ({
    key, badge: '观察中', summary: '查看观测', action: '继续记录'
  }))};
  const {app} = await setup(t, {env: {SPROUTSYNC_AI_API_KEY: 'mock-model-key'}, fetchImpl: async (url, options) => {
    const messages = JSON.parse(options.body).messages;
    sent.push({system: messages[0].content, context: JSON.parse(messages.at(-1).content)});
    const content = sent.at(-1).context.question ? '规则只供提醒。' : JSON.stringify(modelAdvice);
    return Response.json({choices: [{message: {content}}]});
  }});
  const first = await register(app, 'advisor-owner');
  const second = await register(app, 'another-owner');
  for (const owner of [first, second]) {
    await request(app, 'PUT', '/plants/current', {token: owner.token, payload: {plantName: '专属植物', species: '绿萝'}});
  }
  const advice = '/ai/advice?plantName=Guest&species=Other';
  const personalized = await inject(app, 'GET', advice, {token: first.token});
  assert.equal(personalized.headers['cache-control'], 'no-store');
  assert.equal(personalized.json().applyMode, 'advisory_only');
  await request(app, 'GET', advice, {token: first.token});
  assert.equal(sent.length, 1);
  assert.equal(sent[0].context.plantName, '专属植物');
  assert.deepEqual(sent[0].context.careProfile, {values: DEFAULT_VALUES, applyMode: 'advisory_only'});
  assert.match(sent[0].system, /advisory_only.*节点 B/);

  const anon = await request(app, 'GET', advice, {token: 'x'.repeat(43)});
  assert.equal(anon.applyMode, undefined);
  assert.equal(sent[1].context.plantName, 'Guest');
  assert.equal(sent[1].context.careProfile, undefined);
  await request(app, 'GET', advice, {token: second.token});
  assert.equal(sent.length, 3);
  await request(app, 'PUT', '/care-profile', {token: first.token, payload: {values: ADJUSTED_VALUES, expectedRevision: 1}});
  await request(app, 'GET', advice, {token: first.token});
  assert.deepEqual(sent[3].context.careProfile.values, ADJUSTED_VALUES);
  const chat = await request(app, 'POST', '/ai/chat', {token: first.token, payload: {question: '现在的规则是什么？'}});
  assert.equal(chat.applyMode, 'advisory_only');
  assert.deepEqual(sent[4].context.careProfile.values, ADJUSTED_VALUES);
  assert.equal(sent[4].context.plantName, '专属植物');
  assert.ok(!JSON.stringify(sent).includes(first.user.id));
  assert.ok(!JSON.stringify(sent).includes(first.token));
});
