import {createHash, timingSafeEqual} from 'node:crypto';
import {RequestError} from './request-error.mjs';

const REAL_CLAIM_TTL_MS = 15 * 60_000;

function normalizeUid(text) {
  const uid = text.replace(/[:\s-]/g, '').toUpperCase();
  return /^(?:[0-9A-F]{2}){1,32}$/.test(uid) ? uid : null;
}

function digestClaim(code) {
  return createHash('sha256').update(code).digest('hex');
}

function parsePayload(payload) {
  const text = payload.trim();
  if (!text.includes('://')) {
    const uid = normalizeUid(text);
    return uid ? {uid} : {code: text.toUpperCase()};
  }
  try {
    const url = new URL(text);
    const [code, ...duplicateCodes] = url.searchParams.getAll('chamber');
    const [claimCode, ...duplicateClaims] = url.searchParams.getAll('claim');
    if (url.protocol === 'sproutsync:' && url.hostname === 'bind' && ['', '/'].includes(url.pathname) &&
        !url.username && !url.password && !url.port && !url.hash && code?.trim() &&
        duplicateCodes.length === 0 && duplicateClaims.length === 0) {
      return {code: code.trim().toUpperCase(), claimCode};
    }
  } catch {
    // 统一使用下面的业务错误。
  }
  throw new RequestError(400, 'INVALID_BIND_PAYLOAD', '绑定内容需为 SproutSync 绑定 URI、NFC UID 或舱体码');
}

function publicChamber(row) {
  if (!row) return null;
  const {id, chamberCode, source, nfcTagUid, boundAt, bindingRevision} = row;
  return {id, chamberCode, source, hubNode: 'B', bundledNodes: ['A', 'B', 'C'], nfcTagUid, boundAt, bindingRevision};
}

export function createChamberService({store, config, clock}) {
  const uid = config.realChamberNfcUid ? normalizeUid(config.realChamberNfcUid) : null;
  if (config.realChamberNfcUid && !uid) throw new TypeError('SPROUTSYNC_REAL_CHAMBER_NFC_UID 须为十六进制 UID');
  const configuredClaim = config.realChamberClaimCode ? digestClaim(config.realChamberClaimCode) : null;
  store.provisionRealChamber({uid, claimHash: configuredClaim, claimExpiresAt: new Date(clock() + REAL_CLAIM_TTL_MS).toISOString()});

  function verifyClaim(chamber, claimCode, now) {
    const code = claimCode?.trim();
    const defaultClaimAllowed = !configuredClaim && config.allowDefaultRealClaim && code === 'SPROUT-B01';
    const configuredClaimAllowed = configuredClaim && code && chamber.claimHash === configuredClaim &&
      chamber.claimExpiresAt > now &&
      timingSafeEqual(Buffer.from(digestClaim(code), 'hex'), Buffer.from(configuredClaim, 'hex'));
    if (!defaultClaimAllowed && !configuredClaimAllowed) {
      throw new RequestError(403, 'INVALID_CLAIM_CODE', '认领码无效或已过期');
    }
  }

  function current(userId) {
    return {chamber: publicChamber(store.getUserChamber(userId)), plant: store.getPlant(userId)};
  }

  return {
    current,

    bind(user, {payload, claimCode, plantName, species}) {
      const identity = parsePayload(payload);
      return store.transaction(() => {
        const at = new Date(clock()).toISOString();
        let chamber = store.findChamber(identity);
        if (!chamber) throw new RequestError(404, 'CHAMBER_NOT_FOUND', '找不到对应舱体');
        if (chamber.source === 'REAL' && user.isDemo) {
          throw new RequestError(403, 'DEMO_REAL_FORBIDDEN', '演示账号仅可绑定 SIM 舱');
        }
        if (chamber.ownerUserId !== user.id) {
          if (chamber.ownerUserId || store.getUserChamber(user.id)) {
            throw new RequestError(409, 'CHAMBER_BINDING_CONFLICT', '舱体或账号已有绑定');
          }
          if (chamber.source === 'REAL') verifyClaim(chamber, claimCode ?? identity.claimCode, at);
          chamber = store.claimChamber(chamber.id, user.id, at, chamber.source === 'REAL' && Boolean(configuredClaim));
        }
        let plant = store.getPlant(user.id);
        if (!plant && (plantName || species)) {
          plant = store.savePlant(user.id, {plantName: plantName?.trim() || '沐芽', species: species?.trim() || '桌面绿萝'}, at);
        }
        return {chamber: publicChamber(chamber), plant};
      });
    },

    unbind(userId, bindingRevision) {
      return store.transaction(() => {
        if (!store.releaseChamber(userId, bindingRevision)) {
          throw new RequestError(409, 'CHAMBER_BINDING_CONFLICT', '当前绑定已变化，请重新读取舱体');
        }
        return {ok: true, chamber: null, plant: store.getPlant(userId)};
      });
    }
  };
}
