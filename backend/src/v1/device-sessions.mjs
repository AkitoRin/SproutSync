import {profileSnapshot} from './care-profile.mjs';
import {ONLINE_SESSION_WINDOW_MS} from '../storage/sqlite.mjs';
import {jsonBody} from './request-body.mjs';
import {RequestError} from './request-error.mjs';

const nodes = ['A', 'B', 'C'];
const defaultEvidence = '舱体用户确认最近收到实时上报的候选开机会话';

export function candidateFields(candidate) {
  return {
    hasFreshCandidate: Boolean(candidate),
    candidateBootId: candidate?.bootId ?? null,
    candidateLastSeenAt: candidate?.latestLiveReceivedAt ?? null
  };
}

export function registerDeviceSessionRoutes(scope, {hardwareRoute, repository, commands, clock, store}) {
  scope.get('/devices/sessions', hardwareRoute, () => {
    const source = 'REAL';
    const active = repository.listActiveSessions({source});
    const freshCandidates = repository.listFreshCandidates({source, now: clock()});
    return {
      source, observationWindowMs: ONLINE_SESSION_WINDOW_MS,
      active: Object.fromEntries(nodes.map(nodeId => [nodeId, active.find(session => session.nodeId === nodeId) ?? null])),
      freshCandidates, hasPendingRebootCandidates: freshCandidates.length > 0
    };
  });

  scope.post('/devices/sessions/confirm-online', {
    ...hardwareRoute, ...jsonBody({
      nodes: {type: 'array', items: {enum: nodes}},
      evidence: {type: 'string', pattern: '\\S', maxLength: 1024}
    }, [], {optional: true, strictProperties: true})
  }, request => {
    const userId = request.personalSession.user.id;
    const evidence = request.body.evidence?.trim() ?? defaultEvidence;
    if (evidence.length > 1024) throw new RequestError(400, 'INVALID_REQUEST', '确认依据超过长度上限');
    const targets = [...new Set(request.body.nodes ?? nodes)];
    const results = repository.confirmOnlineSessions(targets, {
      actor: `user:${userId}`, evidence, confirmedAt: clock()
    });
    // The board boots with local defaults. Replay the owner's saved settings on B confirmation.
    const config = {acceptNewSessions: true};
    if (results.some(result => result.confirmed && result.nodeId === 'B')) {
      Object.assign(config, profileSnapshot(store.getCareProfile(userId)).values);
    }
    const deviceSyncRequestId = results.some(result => result.confirmed) ? commands.syncConfig({
      userId, chamberId: request.hardwareChamber.id
    }, config, 'SESSION_CONFIRMATION') : null;
    return {source: 'REAL', results, deviceSyncRequestId};
  });
}
