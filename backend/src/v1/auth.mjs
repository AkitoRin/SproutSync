import {createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {RequestError} from './request-error.mjs';

const scrypt = promisify(scryptCallback);
const PASSWORD_PARAMETERS = Object.freeze({N: 2 ** 15, r: 8, p: 3});
const PASSWORD_MAXMEM = 64 * 1024 * 1024;
const MAX_SCRYPT_CONCURRENCY = 2;
const SESSION_TTL_MS = 24 * 60 * 60_000;
const ATTEMPT_WINDOW_MS = 60_000;
const MAX_ATTEMPT_KEYS = 1024;
const WECHAT_TIMEOUT_MS = 5_000;
const DUMMY_SALT = Buffer.alloc(16);
const DUMMY_HASH = Buffer.alloc(32);
const MAX_AVATAR_BYTES = 256 * 1024;
const MAX_AVATAR_BASE64_LENGTH = Math.ceil(MAX_AVATAR_BYTES / 3) * 4;
const AVATAR_SIGNATURES = {
  png: bytes => bytes.toString('hex', 0, 8) === '89504e470d0a1a0a',
  jpeg: bytes => bytes.toString('hex', 0, 3) === 'ffd8ff',
  webp: bytes => bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
};

export function credentialDigest(token) {
  return createHash('sha256').update(token).digest('hex');
}

function publicUser(row) {
  const {id, login, nickname, isDemo, wechatBound, avatarHash} = row;
  const avatarUrl = avatarHash ? '/api/v1/auth/avatar/' + id + '?v=' + avatarHash : null;
  return {id, login, nickname, isDemo: Boolean(isDemo), wechatBound: Boolean(wechatBound), avatarUrl};
}

function parseAvatar(dataUrl) {
  const invalid = () => new RequestError(400, 'INVALID_AVATAR', '头像须为不超过 256 KiB 的 PNG、JPEG 或 WebP 图片');
  const header = /^data:image\/(png|jpeg|jpg|webp);base64,/.exec(dataUrl);
  if (!header) throw invalid();
  const [prefix, subtype] = header;
  const encoded = dataUrl.slice(prefix.length);
  if (!encoded.length || encoded.length > MAX_AVATAR_BASE64_LENGTH || encoded.length % 4 !== 0) throw invalid();
  const bytes = Buffer.from(encoded, 'base64');
  const format = subtype === 'jpg' ? 'jpeg' : subtype;
  // Buffer 的 Base64 解码允许忽略部分无效字符，因此同时校验重新编码的结果。
  if (bytes.length > MAX_AVATAR_BYTES || bytes.toString('base64') !== encoded || !AVATAR_SIGNATURES[format](bytes)) {
    throw invalid();
  }
  return {mime: 'image/' + format, bytes, hash: createHash('sha256').update(bytes).digest('hex')};
}

function loginKey(login) {
  const normalized = login.trim().toLowerCase();
  const length = Array.from(normalized).length;
  if (length < 3 || length > 40 || /\p{Cc}/u.test(normalized)) {
    throw new RequestError(400, 'INVALID_LOGIN', '登录名须为 3 到 40 个有效字符');
  }
  return normalized;
}

function parsePasswordRecord(encoded) {
  if (!encoded) return null;
  try {
    const record = JSON.parse(encoded);
    if (record?.version !== 1 || record.algorithm !== 'scrypt' ||
        Object.entries(PASSWORD_PARAMETERS).some(([key, value]) => record[key] !== value) ||
        typeof record.salt !== 'string' || typeof record.hash !== 'string' ||
        !/^[0-9a-f]{32}$/.test(record.salt) || !/^[0-9a-f]{64}$/.test(record.hash)) return null;
    return {salt: Buffer.from(record.salt, 'hex'), hash: Buffer.from(record.hash, 'hex')};
  } catch {
    return null;
  }
}

export function createAuthService({store, config, clock, timeoutSignal, upstream}) {
  const attempts = new Map();
  let activeScrypt = 0;

  function limit(key, maximum) {
    const now = clock();
    let bucket = attempts.get(key);
    if (!bucket || now >= bucket.until) {
      if (attempts.size >= MAX_ATTEMPT_KEYS) {
        for (const [id, item] of attempts) {
          if (now >= item.until) attempts.delete(id);
        }
      }
      if (attempts.size >= MAX_ATTEMPT_KEYS) throw new RequestError(429, 'RATE_LIMITED', '请求过于频繁，请稍后重试');
      bucket = {count: 0, until: now + ATTEMPT_WINDOW_MS};
      attempts.set(key, bucket);
    }
    if (bucket.count >= maximum) throw new RequestError(429, 'RATE_LIMITED', '请求过于频繁，请稍后重试');
    bucket.count += 1;
  }

  async function derive(password, salt) {
    if (activeScrypt >= MAX_SCRYPT_CONCURRENCY) {
      throw new RequestError(429, 'AUTH_BUSY', '登录服务繁忙，请稍后重试');
    }
    activeScrypt += 1;
    try {
      return await scrypt(password, salt, 32, {...PASSWORD_PARAMETERS, maxmem: PASSWORD_MAXMEM});
    } finally {
      activeScrypt -= 1;
    }
  }

  function issueSession(row, authMethod) {
    const token = randomBytes(32).toString('base64url');
    const now = clock();
    const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
    store.saveSession({tokenHash: credentialDigest(token), userId: row.id, at: new Date(now).toISOString(), expiresAt, authMethod});
    return {token, expiresAt, user: publicUser(row)};
  }

  async function wechatOpenId(code) {
    const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
    url.search = new URLSearchParams({
      appid: config.wechatAppId, secret: config.wechatSecret, js_code: code, grant_type: 'authorization_code'
    });
    let response;
    try {
      response = await upstream(url, {method: 'GET', signal: timeoutSignal(WECHAT_TIMEOUT_MS)});
    } catch {
      throw new RequestError(502, 'WECHAT_UPSTREAM_FAILED', '微信登录服务暂不可用');
    }
    const codeStatus = Number(response?.errcode ?? 0);
    if (codeStatus === 40029 || codeStatus === 40163) {
      throw new RequestError(401, 'WECHAT_INVALID_CODE', '微信登录凭证无效或已使用');
    }
    const openid = typeof response?.openid === 'string' ? response.openid.trim() : '';
    if (codeStatus !== 0 || !openid || openid.length > 128) {
      throw new RequestError(502, 'WECHAT_UPSTREAM_FAILED', '微信登录服务未返回可用身份');
    }
    return openid;
  }

  return {
    limit,
    issueSession,

    session(authorization, {includeDisabledDemo = false} = {}) {
      const match = typeof authorization === 'string' && /^Bearer +([A-Za-z0-9_-]{43})$/i.exec(authorization);
      if (!match) return null;
      const tokenHash = credentialDigest(match[1]);
      const row = store.getSession(tokenHash, new Date(clock()).toISOString());
      if (!row || (row.isDemo && !config.allowDemoAuth && !includeDisabledDemo)) return null;
      return {tokenHash, authMethod: row.authMethod, user: publicUser(row)};
    },

    async register({login, password, nickname}, ip) {
      const normalized = loginKey(login);
      limit(`register:${ip}`, 10);
      const duplicate = () => new RequestError(409, 'LOGIN_TAKEN', '登录名已被使用');
      if (store.findLogin(normalized)) throw duplicate();
      const salt = randomBytes(16);
      const hash = await derive(password, salt);
      const passwordRecord = JSON.stringify({
        version: 1, algorithm: 'scrypt', ...PASSWORD_PARAMETERS, salt: salt.toString('hex'), hash: hash.toString('hex')
      });
      const at = new Date(clock()).toISOString();
      return store.transaction(() => {
        const row = store.createLocalUser({id: randomUUID(), login: normalized, nickname: nickname?.trim() || normalized,
          passwordRecord, at});
        if (!row) throw duplicate();
        return issueSession(row, 'PASSWORD');
      });
    },

    async login({login, password}, ip) {
      const normalized = loginKey(login);
      limit(`login-ip:${ip}`, 20);
      limit(`login-account:${ip}:${normalized}`, 6);
      const row = store.findLogin(normalized);
      const record = parsePasswordRecord(row?.passwordRecord);
      const actual = await derive(password, record?.salt ?? DUMMY_SALT);
      const matches = timingSafeEqual(actual, record?.hash ?? DUMMY_HASH);
      if (!record || !matches) throw new RequestError(401, 'INVALID_CREDENTIALS', '登录名或密码有误');
      return store.transaction(() => issueSession(store.getUserById(row.id), 'PASSWORD'));
    },

    async wechat({code, nickname}, ip) {
      if (!config.wechatAppId || !config.wechatSecret) {
        throw new RequestError(503, 'WECHAT_NOT_CONFIGURED', '服务端尚未配置微信登录');
      }
      limit(`wechat:${ip}`, 30);
      const openid = await wechatOpenId(code.trim());
      return store.transaction(() => issueSession(store.upsertWechatUser({
        id: randomUUID(), appId: config.wechatAppId, openid, nickname: nickname?.trim() || null,
        at: new Date(clock()).toISOString()
      }), 'WECHAT_MINI'));
    },

    demo(ip) {
      if (!config.allowDemoAuth) throw new RequestError(403, 'DEMO_AUTH_DISABLED', '演示登录已关闭');
      limit(`demo:${ip}`, 20);
      return store.transaction(() => issueSession(store.getDemoUser(new Date(clock()).toISOString()), 'DEMO'));
    },

    updateProfile(userId, {nickname, avatarDataUrl}) {
      if (nickname === undefined && avatarDataUrl === undefined) {
        throw new RequestError(400, 'INVALID_REQUEST', '请提供昵称或头像');
      }
      const trimmedNickname = nickname?.trim();
      if (trimmedNickname !== undefined && (!trimmedNickname || Array.from(trimmedNickname).length > 40)) {
        throw new RequestError(400, 'INVALID_NICKNAME', '昵称须为 1 到 40 个字符');
      }
      const avatar = typeof avatarDataUrl === 'string' ? parseAvatar(avatarDataUrl) : avatarDataUrl;
      const row = store.updateUserProfile(userId, {nickname: trimmedNickname, avatar}, new Date(clock()).toISOString());
      return {user: publicUser(row)};
    },

    logout(tokenHash) {
      store.revokeSession(tokenHash, new Date(clock()).toISOString());
      return {ok: true};
    }
  };
}
