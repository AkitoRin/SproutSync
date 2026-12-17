/** @file sproutsync_input_state.c @brief B 的会话、序号与字段观察窗口；无外设操作。 */
#include <string.h>
#include "sproutsync_input_state.h"

static int WithinWindow(uint32_t received, uint32_t now, uint32_t frequency)
{
    /* 无符号差值支持一次 tick 回绕；工作任务持续轮询并将已过期标志锁存。 */
    return frequency != 0U && (uint64_t)(uint32_t)(now - received) * 1000ULL <=
        SPROUTSYNC_INPUT_WINDOW_MS * frequency;
}

static int PostureFresh(uint32_t received, uint32_t now, uint32_t frequency)
{
    return frequency != 0U && (uint64_t)(uint32_t)(now - received) * 1000ULL <
        SPROUTSYNC_POT_WINDOW_MS * frequency;
}

void SproutSyncInputStateInit(SproutSyncInputState *state)
{
    (void)memset(state, 0, sizeof(*state));
}

void SproutSyncInputStateInvalidate(SproutSyncInputState *state)
{
    for (unsigned int source = 0; source < 2U; ++source) {
        for (unsigned int node = 0; node < 2U; ++node) {
            state->sessions[source][node].candidate_count = 0U;
            state->sessions[source][node].pot_event.message.boot_id[0] = '\0';
        }
        for (unsigned int slot = 0; slot < SPROUTSYNC_INPUT_SLOT_COUNT; ++slot) {
            SproutSyncInputObservation *value = &state->nodes[source][slot];
            value->node_observed = 0;
            value->pot_upright = 0;
            value->field_observed = 0;
            value->field_recovery_required = value->seen;
            value->field_recovery_floor = value->highest_seq;
            value->soil_observed = 0;
            value->soil_calibrating = 0;
            value->soil_raw_valid = 0;
            value->soil_recovery_required = value->seen;
            value->soil_recovery_floor = value->highest_seq;
        }
    }
}

void SproutSyncInputStateExpire(SproutSyncInputState *state, uint32_t now, uint32_t frequency)
{
    for (unsigned int source = 0; source < 2U; ++source) {
        for (unsigned int slot = 0; slot < SPROUTSYNC_INPUT_SLOT_COUNT; ++slot) {
            SproutSyncInputObservation *value = &state->nodes[source][slot];
            if (!WithinWindow(value->last_tick, now, frequency)) value->node_observed = 0;
            if (value->pot_upright && !PostureFresh(value->pot_tick, now, frequency)) value->pot_upright = 0;
            if (!WithinWindow(value->field_tick, now, frequency)) value->field_observed = 0;
            if (!WithinWindow(value->soil_tick, now, frequency)) {
                value->soil_observed = 0;
                value->soil_calibrating = 0;
                value->soil_raw_valid = 0;
            }
        }
    }
}

static int IsPotEvent(const SproutSyncInputMessage *message)
{
    return message->kind == SPROUTSYNC_INPUT_C_EVENT &&
        (strcmp(message->event_code, "POT_TIPPED") == 0 || strcmp(message->event_code, "POT_UPRIGHT") == 0);
}

static int IsPotTrip(const SproutSyncInputMessage *message)
{
    return message->pot_tipped || (IsPotEvent(message) && strcmp(message->event_code, "POT_TIPPED") == 0);
}

SproutSyncInputOutcome SproutSyncInputStateApply(SproutSyncInputState *state,
    const SproutSyncInputMessage *message, uint64_t fingerprint, int retained,
    uint32_t received_tick, uint32_t now, uint32_t frequency)
{
    SproutSyncInputSlot slot = SproutSyncInputSlotForKind(message->kind);
    SproutSyncInputObservation *value = &state->nodes[(unsigned int)message->source][slot];
    int advances_node;
    int has_field = 0;
    int negative_quality = 0;
    if (slot == SPROUTSYNC_INPUT_A_SLOT) {
        has_field = message->lux_present;
        negative_quality = message->lux_quality_present && !message->lux_quality_ok;
    } else if (slot == SPROUTSYNC_INPUT_C_COVER_SLOT) {
        has_field = message->cover_present;
        negative_quality = message->imu_quality_present && !message->imu_valid;
    }
    int affects_field = has_field || negative_quality;
    int has_soil = message->kind == SPROUTSYNC_INPUT_A_TELEMETRY &&
        (message->soil_raw_present || message->soil_pct_present);
    int negative_soil = message->kind == SPROUTSYNC_INPUT_A_TELEMETRY &&
        message->soil_quality_present && !message->soil_quality_ok;
    int affects_soil = has_soil || negative_soil;
    int advances_primary;
    int advances_soil;
    int advances_pot;
    SproutSyncInputStateExpire(state, now, frequency);
    if (retained) return SPROUTSYNC_INPUT_RETAINED;
    if (!WithinWindow(received_tick, now, frequency)) return SPROUTSYNC_INPUT_EXPIRED;
    if (!value->seen) {
        value->seen = 1;
        (void)strcpy(value->boot_id, message->boot_id);
        advances_node = 1;
    } else {
        if (strcmp(value->boot_id, message->boot_id) != 0) {
            value->session_conflict = 1;
            value->node_observed = value->field_observed = value->soil_observed = 0;
            value->soil_calibrating = value->soil_raw_valid = 0;
            if (value->candidate_boot_id[0] == '\0') (void)strcpy(value->candidate_boot_id, message->boot_id);
            return SPROUTSYNC_INPUT_CANDIDATE;
        }
        if (value->session_conflict) return SPROUTSYNC_INPUT_CANDIDATE;
        advances_node = message->seq > value->highest_seq;
        if (advances_node && message->uptime_ms < value->last_uptime_ms) {
            value->session_conflict = 1;
            value->node_observed = value->field_observed = value->soil_observed = 0;
            value->soil_calibrating = value->soil_raw_valid = 0;
            return SPROUTSYNC_INPUT_COLLISION;
        }
    }
    for (unsigned int i = 0; i < SPROUTSYNC_INPUT_RECEIPTS; ++i) {
        SproutSyncInputReceipt *receipt = &value->receipts[i];
        if (receipt->used && receipt->seq == message->seq) {
            if (receipt->fingerprint == fingerprint) return SPROUTSYNC_INPUT_DUPLICATE;
            value->session_conflict = 1;
            value->node_observed = value->field_observed = value->soil_observed = 0;
            value->soil_calibrating = value->soil_raw_valid = 0;
            return SPROUTSYNC_INPUT_COLLISION;
        }
    }
    advances_primary = affects_field && (!value->field_seen || message->seq > value->field_seq) &&
        (!value->field_recovery_required || message->seq > value->field_recovery_floor);
    advances_soil = affects_soil && (!value->soil_seen || message->seq > value->soil_seq) &&
        (!value->soil_recovery_required || message->seq > value->soil_recovery_floor);
    advances_pot = ((message->kind == SPROUTSYNC_INPUT_C_STATE && (advances_node || message->pot_tipped)) ||
        IsPotEvent(message)) &&
        (!value->pot_seen || message->seq > value->pot_seq) &&
        (!value->field_recovery_required || message->seq > value->field_recovery_floor);
    if (!advances_node && !advances_primary && !advances_soil && !advances_pot) {
        return SPROUTSYNC_INPUT_OLD;
    }
    SproutSyncInputReceipt *receipt = &value->receipts[value->receipt_next];
    receipt->used = 1;
    receipt->seq = message->seq;
    receipt->fingerprint = fingerprint;
    value->receipt_next = (value->receipt_next + 1U) % SPROUTSYNC_INPUT_RECEIPTS;
    if (advances_node) {
        value->highest_seq = message->seq;
        value->last_uptime_ms = message->uptime_ms;
        value->last_tick = received_tick;
        value->node_observed = 1;
    }
    /* 字段投影跨 state/event 比序号，避免无关事件挡住较新的维护快照。 */
    if (affects_field && (!value->field_seen || message->seq > value->field_seq)) {
        int can_recover = !value->field_recovery_required || message->seq > value->field_recovery_floor;
        value->field_seen = 1;
        value->field_seq = message->seq;
        value->field_tick = received_tick;
        if (negative_quality) {
            value->field_observed = 0;
            value->field_recovery_required = 1;
            value->field_recovery_floor = message->seq;
        } else if (can_recover) value->field_recovery_required = 0;
        if (has_field && slot == SPROUTSYNC_INPUT_A_SLOT) {
            value->lux = message->lux;
            value->field_observed = can_recover && !negative_quality && message->lux_valid;
        } else if (has_field) {
            value->cover_state = message->cover_state;
            value->field_observed = can_recover && !negative_quality && message->imu_valid && message->cover_state != SPROUTSYNC_COVER_UNKNOWN;
            if (can_recover && message->cover_state == SPROUTSYNC_COVER_OPEN) value->cover_open = 1;
            if (value->field_observed && message->cover_state == SPROUTSYNC_COVER_CLOSED) value->cover_open = 0;
        }
    }
    if (advances_pot) {
        value->pot_seen = 1;
        value->pot_seq = message->seq;
        if (IsPotTrip(message)) {
            value->pot_tipped = 1;
            value->pot_upright = 0;
        } else if (message->kind == SPROUTSYNC_INPUT_C_STATE) {
            /* An old UPRIGHT event or a cover-only snapshot must never grant control. */
            value->pot_upright = advances_node && message->imu_valid && message->pot_upright &&
                PostureFresh(received_tick, now, frequency);
            if (value->pot_upright) {
                value->pot_tick = received_tick;
                value->pot_tipped = 0;
            }
        }
    }
    if (message->kind != SPROUTSYNC_INPUT_A_TELEMETRY && message->imu_quality_present && !message->imu_valid) {
        SproutSyncInputObservation *cover = &state->nodes[message->source][SPROUTSYNC_INPUT_C_COVER_SLOT];
        if (!cover->pot_seen || message->seq >= cover->pot_seq) {
            cover->pot_upright = 0;
            cover->pot_seen = 1;
            cover->pot_seq = message->seq;
        }
    }
    if (affects_soil && (!value->soil_seen || message->seq > value->soil_seq)) {
        int can_recover_soil = !value->soil_recovery_required || message->seq > value->soil_recovery_floor;
        value->soil_seen = 1;
        value->soil_seq = message->seq;
        value->soil_tick = received_tick;
        if (negative_soil) {
            value->soil_observed = 0;
            value->soil_calibrating = can_recover_soil && message->soil_calibrating && message->soil_raw_valid;
            value->soil_raw_valid = value->soil_calibrating;
            if (value->soil_raw_valid) {
                value->soil_raw = message->soil_raw;
            }
            if (!message->soil_calibrating) {
                value->soil_recovery_required = 1;
                value->soil_recovery_floor = message->seq;
            } else if (can_recover_soil) {
                value->soil_recovery_required = 0;
            }
        } else if (can_recover_soil) {
            value->soil_recovery_required = 0;
        }
        if (!negative_soil && has_soil) {
            value->soil_calibrating = 0;
            value->soil_raw_valid = can_recover_soil && message->soil_raw_valid;
            if (value->soil_raw_valid) {
                value->soil_raw = message->soil_raw;
            }
            if (message->soil_pct_present) {
                value->soil_moisture_pct = message->soil_moisture_pct;
                value->soil_observed = can_recover_soil && message->soil_pct_valid;
            } else {
                value->soil_observed = 0;
            }
        }
    }
    return SPROUTSYNC_INPUT_ACCEPTED;
}

static void RecordActive(SproutSyncInputSession *session, const SproutSyncInputMessage *message, uint32_t tick)
{
    if (session->active_boot[0] == '\0' ||
        (message->seq > session->active_seq && message->uptime_ms >= session->active_uptime_ms)) {
        (void)strcpy(session->active_boot, message->boot_id);
        session->active_seq = message->seq;
        session->active_uptime_ms = message->uptime_ms;
        session->active_tick = tick;
    }
}

static void MarkCandidate(SproutSyncInputObservation *observation, const char *boot_id)
{
    observation->session_conflict = 1;
    observation->pot_upright = 0;
    (void)strcpy(observation->candidate_boot_id, boot_id);
    observation->node_observed = observation->field_observed = observation->soil_observed = 0;
    observation->soil_calibrating = observation->soil_raw_valid = 0;
}

static void AssertPostureTrip(SproutSyncInputObservation *cover, const SproutSyncInputMessage *message)
{
    if (IsPotTrip(message)) cover->pot_tipped = 1;
    if (message->cover_present && message->cover_state == SPROUTSYNC_COVER_OPEN) cover->cover_open = 1;
}

static int RecordCandidate(SproutSyncInputSession *session, const SproutSyncInputMessage *message,
    uint64_t fingerprint, uint32_t tick, uint32_t now, uint32_t frequency)
{
    SproutSyncInputCandidate candidate = {*message, fingerprint, tick};
    if (session->candidate_count != 0U) {
        const SproutSyncInputCandidate *last = &session->candidates[session->candidate_count - 1U];
        if (strcmp(last->message.boot_id, message->boot_id) != 0 || !WithinWindow(last->tick, now, frequency)) {
            session->candidate_count = 0U;
            session->pot_event.message.boot_id[0] = '\0';
        } else if (message->seq <= last->message.seq || message->uptime_ms < last->message.uptime_ms) {
            return 0;
        }
    }
    if (session->candidate_count == 2U) {
        session->candidates[0] = session->candidates[1];
        session->candidate_count = 1U;
    }
    session->candidates[session->candidate_count++] = candidate;
    if (IsPotEvent(message)) session->pot_event = candidate;
    return 1;
}

static void AdoptSession(SproutSyncInputState *state, unsigned int source, unsigned int node,
    uint32_t now, uint32_t frequency)
{
    SproutSyncInputSession *session = &state->sessions[source][node];
    SproutSyncInputObservation *observations = state->nodes[source];
    if (session->candidate_count == 0U ||
        !WithinWindow(session->candidates[session->candidate_count - 1U].tick, now, frequency)) return;

    if (node == 0U) {
        (void)memset(&observations[SPROUTSYNC_INPUT_A_SLOT], 0, sizeof(*observations));
    } else {
        SproutSyncInputObservation *cover = &observations[SPROUTSYNC_INPUT_C_COVER_SLOT];
        int tipped = cover->pot_tipped;
        int open = cover->cover_open;
        (void)memset(cover, 0, sizeof(*cover));
        (void)memset(&observations[SPROUTSYNC_INPUT_C_ANGLE_SLOT], 0, sizeof(*observations));
        /* A reboot does not clear a previous trip. Fresh posture from the new session can clear it. */
        cover->pot_tipped = tipped;
        cover->cover_open = open;
    }
    (void)strcpy(session->retired_boot, session->active_boot);
    session->active_boot[0] = '\0';
    if (session->pot_event.message.boot_id[0] != '\0') {
        const SproutSyncInputCandidate *event = &session->pot_event;
        (void)SproutSyncInputStateApply(state, &event->message, event->fingerprint, 0, event->tick, now, frequency);
        session->pot_event.message.boot_id[0] = '\0';
    }
    for (unsigned int i = 0; i < session->candidate_count; ++i) {
        const SproutSyncInputCandidate *candidate = &session->candidates[i];
        RecordActive(session, &candidate->message, candidate->tick);
        (void)SproutSyncInputStateApply(state, &candidate->message, candidate->fingerprint, 0, candidate->tick, now, frequency);
    }
    session->candidate_count = 0U;
}

SproutSyncInputOutcome SproutSyncInputStateApplyWithSessions(SproutSyncInputState *state,
    const SproutSyncInputMessage *message, uint64_t fingerprint, int retained,
    uint32_t received_tick, uint32_t now, uint32_t frequency, uint32_t adopt_stale_ms)
{
    unsigned int source = (unsigned int)message->source;
    unsigned int node = message->kind == SPROUTSYNC_INPUT_A_TELEMETRY ? 0U : 1U;
    SproutSyncInputSession *session = &state->sessions[source][node];
    SproutSyncInputObservation *observations = state->nodes[source];
    SproutSyncInputStateExpire(state, now, frequency);
    if (retained) return SPROUTSYNC_INPUT_RETAINED;
    if (!WithinWindow(received_tick, now, frequency)) return SPROUTSYNC_INPUT_EXPIRED;
    if (strcmp(session->retired_boot, message->boot_id) == 0) return SPROUTSYNC_INPUT_OLD;
    if (session->active_boot[0] == '\0' || strcmp(session->active_boot, message->boot_id) == 0) {
        int advances = message->seq > session->active_seq && message->uptime_ms >= session->active_uptime_ms;
        RecordActive(session, message, received_tick);
        if (node == 1U && observations[SPROUTSYNC_INPUT_C_COVER_SLOT].session_conflict) {
            if (advances) AssertPostureTrip(&observations[SPROUTSYNC_INPUT_C_COVER_SLOT], message);
            return SPROUTSYNC_INPUT_CANDIDATE;
        }
        return SproutSyncInputStateApply(state, message, fingerprint, 0, received_tick, now, frequency);
    }
    if (!RecordCandidate(session, message, fingerprint, received_tick, now, frequency)) return SPROUTSYNC_INPUT_CANDIDATE;

    if (node == 0U) {
        MarkCandidate(&observations[SPROUTSYNC_INPUT_A_SLOT], message->boot_id);
    } else {
        SproutSyncInputObservation *cover = &observations[SPROUTSYNC_INPUT_C_COVER_SLOT];
        MarkCandidate(cover, message->boot_id);
        MarkCandidate(&observations[SPROUTSYNC_INPUT_C_ANGLE_SLOT], message->boot_id);
        /* A corroborated session is needed to release an interlock, but a new trip fails safe. */
        AssertPostureTrip(cover, message);
    }
    if (session->candidate_count == 2U &&
        (uint64_t)(uint32_t)(now - session->active_tick) * 1000ULL > (uint64_t)adopt_stale_ms * frequency) {
        AdoptSession(state, source, node, now, frequency);
        return SPROUTSYNC_INPUT_ACCEPTED;
    }
    return SPROUTSYNC_INPUT_CANDIDATE;
}

void SproutSyncInputStateAcceptSessions(SproutSyncInputState *state, uint32_t now, uint32_t frequency)
{
    for (unsigned int source = 0; source < 2U; ++source) {
        for (unsigned int node = 0; node < 2U; ++node) AdoptSession(state, source, node, now, frequency);
    }
}
