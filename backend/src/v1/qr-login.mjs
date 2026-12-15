import {randomBytes, randomInt, timingSafeEqual} from 'node:crypto';
import {credentialDigest} from './auth.mjs';
import {RequestError} from './request-error.mjs';

const QR_TTL_MS = 120_000;
const EXPIRED_RECORD_GRACE_MS = 24 * 60 * 60_000;
const MISSING_HASH = '0'.repeat(64);

export function createQrLoginService({store, auth, config, clock, renderWechatQr}) {
  const allowPassword = !config.isProduction && (!config.wechatAppId || !config.wechatSecret);
  const now = () => new Date(clock()).toISOString();

  function requireApprover({authMethod, user}) {
    if (user.isDemo || authMethod === 'DEMO') {
      throw new RequestError(403, 'DEMO_QR_FORBIDDEN', '演示账号不可授权网页登录');
    }
    if (authMethod !== 'WECHAT_MINI' && !(allowPassword && authMethod === 'PASSWORD')) {
      throw new RequestError(403, 'QR_MINI_SESSION_REQUIRED', '请在微信小程序中登录后授权');
    }
  }

  function verifiedTicket({ticket, pollSecret}) {
    const row = store.getQrLogin(ticket);
    const expected = Buffer.from(row?.pollSecretHash ?? MISSING_HASH, 'hex');
    const received = Buffer.from(credentialDigest(pollSecret), 'hex');
    const matches = expected.length === received.length && timingSafeEqual(expected, received);
    if (!row || !matches) throw new RequestError(404, 'QR_TICKET_NOT_FOUND', '扫码票据不可用');
    return row;
  }

  function undecidedTicket(ticket, userId, at) {
    const row = store.getQrLogin(ticket);
    if (!row) throw new RequestError(404, 'QR_TICKET_NOT_FOUND', '扫码票据不可用');
    if (row.expiresAt <= at) throw new RequestError(410, 'QR_EXPIRED', '二维码已过期，请刷新');
    if (row.scannedByUserId && row.scannedByUserId !== userId) {
      throw new RequestError(409, 'QR_SCANNER_CONFLICT', '二维码已由另一个账号扫描');
    }
    if (row.consumedAt || (row.state !== 'PENDING' && row.state !== 'SCANNED')) {
      throw new RequestError(409, 'QR_ALREADY_DECIDED', '本次网页登录授权已经处理');
    }
    return row;
  }

  return {
    async create(ip) {
      auth.limit(`qr-create:${ip}`, 12);
      const time = clock();
      const ticket = randomBytes(16).toString('hex');
      const pollSecret = randomBytes(32).toString('base64url');
      const confirmCode = randomInt(36 ** 4).toString(36).padStart(4, '0').toUpperCase();
      const expiresAt = new Date(time + QR_TTL_MS).toISOString();
      store.transaction(() => store.createQrLogin({ticket, pollSecretHash: credentialDigest(pollSecret), confirmCode,
        at: new Date(time).toISOString(), expiresAt}, new Date(time - EXPIRED_RECORD_GRACE_MS).toISOString()));
      const wxacodeDataUrl = await renderWechatQr(ticket);
      return {ticket, pollSecret, confirmCode, expiresAt, qrPayload: `sproutsync://web-login?ticket=${ticket}`, wxacodeDataUrl};
    },

    poll(proof) {
      const row = verifiedTicket(proof);
      const consumed = Boolean(row.consumedAt);
      return {state: !consumed && row.expiresAt <= now() ? 'EXPIRED' : row.state,
        confirmCode: row.confirmCode, expiresAt: row.expiresAt, consumed, scannedByNickname: row.scannedByNickname};
    },

    scan({ticket}, session) {
      requireApprover(session);
      return store.transaction(() => {
        const {id} = session.user;
        const row = undecidedTicket(ticket, id, now());
        if (row.state === 'PENDING') store.markQrScanned(ticket, id);
        return {state: 'SCANNED', confirmCode: row.confirmCode, expiresAt: row.expiresAt};
      });
    },

    decide({ticket}, session, state) {
      requireApprover(session);
      return store.transaction(() => {
        const at = now();
        const {id} = session.user;
        const row = undecidedTicket(ticket, id, at);
        store.decideQrLogin(ticket, id, state, at);
        return {ok: true, state, confirmCode: row.confirmCode};
      });
    },

    exchange(proof) {
      return store.transaction(() => {
        const row = verifiedTicket(proof);
        const at = now();
        if (row.consumedAt) throw new RequestError(409, 'QR_ALREADY_CONSUMED', '网页登录凭据已领取，请重新扫码');
        if (row.expiresAt <= at) throw new RequestError(410, 'QR_EXPIRED', '二维码已过期，请刷新');
        if (row.state !== 'CONFIRMED' || !store.consumeQrLogin(proof.ticket, at)) {
          throw new RequestError(409, 'QR_NOT_CONFIRMED', '本次网页登录未获得确认');
        }
        const user = store.getUserById(row.scannedByUserId);
        return {...auth.issueSession(user, 'QR_WEB'), authMethod: 'QR_WEB'};
      });
    }
  };
}
