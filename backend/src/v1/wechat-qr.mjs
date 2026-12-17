import {readUpstreamJson} from './upstream.mjs';

const WECHAT_TIMEOUT_MS = 5_000;
const REFRESH_MARGIN_MS = 5 * 60_000;
const TOKEN_ERRORS = new Set([40001, 40014, 42001]);

function jsonPost(body, signal) {
  return {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body), signal};
}

export function createWechatQrRenderer({config, fetchImpl, clock, timeoutSignal}) {
  let cachedToken;
  let pendingToken;

  async function loadToken(signal) {
    const url = new URL('https://api.weixin.qq.com/cgi-bin/stable_token');
    const result = await readUpstreamJson(fetchImpl, url, jsonPost({
      grant_type: 'client_credential', appid: config.wechatAppId, secret: config.wechatSecret, force_refresh: false
    }, signal));
    const token = result?.access_token;
    const duration = Number(result?.expires_in) * 1000;
    if (Number(result?.errcode ?? 0) !== 0 || typeof token !== 'string' || !token || !Number.isFinite(duration) || duration <= 0) {
      throw new Error('微信未返回有效的接口凭据');
    }
    cachedToken = {value: token, refreshAt: clock() + duration - REFRESH_MARGIN_MS};
    return token;
  }

  function accessToken(signal) {
    if (cachedToken?.refreshAt > clock()) return cachedToken.value;
    pendingToken ??= loadToken(signal).finally(() => { pendingToken = undefined; });
    return pendingToken;
  }

  return async ticket => {
    if (!config.wechatAppId || !config.wechatSecret) return null;
    try {
      const signal = timeoutSignal(WECHAT_TIMEOUT_MS);
      const token = await accessToken(signal);
      signal.throwIfAborted();
      const url = new URL('https://api.weixin.qq.com/wxa/getwxacodeunlimit');
      url.searchParams.set('access_token', token);
      const response = await fetchImpl(url, {...jsonPost({
        scene: ticket, page: 'pages/qr-confirm/qr-confirm', env_version: config.wechatQrEnvVersion,
        check_path: false, width: 280
      }, signal), redirect: 'error'});
      const mime = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (response.ok && mime.includes('image/')) {
        const bytes = Buffer.from(await response.arrayBuffer());
        signal.throwIfAborted();
        return bytes.length ? `data:image/png;base64,${bytes.toString('base64')}` : null;
      }
      if (mime.includes('json')) {
        const result = await response.json();
        // 凭据失效时由下一张票据重取，每张票据最多请求一次生码。
        if (TOKEN_ERRORS.has(Number(result?.errcode)) && cachedToken?.value === token) cachedToken = undefined;
      } else {
        await response.body?.cancel();
      }
    } catch {
      // 普通二维码使用本服务的票据，不依赖微信的生码接口。
    }
    return null;
  };
}
