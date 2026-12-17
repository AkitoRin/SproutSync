import {RequestError} from './request-error.mjs';

export const DEFAULTS = Object.freeze({
  luxLowThreshold: 2000, soilDryThresholdPct: 30, waterDurationSec: 5, waterCooldownSec: 60
});
export const LIMITS = Object.freeze({
  luxLowThreshold: Object.freeze({min: 50, max: 5000, step: 50}),
  soilDryThresholdPct: Object.freeze({min: 15, max: 60, step: 5}),
  waterDurationSec: Object.freeze({min: 5, max: 60, step: 1}),
  waterCooldownSec: Object.freeze({min: 60, max: 600, step: 60})
});
export const CARE_APPLY_MODE = 'advisory_only';

export function profileSnapshot(row) {
  const {revision = 1, updatedAt = null, ...values} = row ?? DEFAULTS;
  return {values, defaults: DEFAULTS, limits: LIMITS, revision, applyMode: CARE_APPLY_MODE, updatedAt};
}

export function saveProfile(store, userId, {values, field, expectedRevision}, at) {
  return store.transaction(() => {
    const current = profileSnapshot(store.getCareProfile(userId));
    if (current.revision !== expectedRevision) {
      throw new RequestError(409, 'CARE_PROFILE_CONFLICT', '规则已有更新，请以最新版本为准', {current});
    }
    const next = values ?? (field ? {...current.values, [field]: DEFAULTS[field]} : DEFAULTS);
    const revision = current.revision + 1;
    store.saveCareProfile(userId, next, revision, at);
    return profileSnapshot({...next, revision, updatedAt: at});
  });
}
