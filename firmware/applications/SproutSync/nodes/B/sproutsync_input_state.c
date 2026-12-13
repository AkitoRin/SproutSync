/** @file sproutsync_input_state.c @brief B 的会话、序号与字段观察窗口；无外设操作。 */
#include <string.h>
#include "sproutsync_input_state.h"

static int WithinWindow(uint32_t received, uint32_t now, uint32_t frequency)
{
    /* 无符号差值支持一次 tick 回绕；工作任务持续轮询并将已过期标志锁存。 */
    return frequency != 0U && (uint64_t)(uint32_t)(now - received) * 1000ULL <=
        SPROUTSYNC_INPUT_WINDOW_MS * frequency;
}

void SproutSyncInputStateInit(SproutSyncInputState *state)
{
    (void)memset(state, 0, sizeof(*state));
}

void SproutSyncInputStateInvalidate(SproutSyncInputState *state)
{
    for (unsigned int source = 0; source < 2U; ++source) {
        for (unsigned int slot = 0; slot < SPROUTSYNC_INPUT_SLOT_COUNT; ++slot) {
            SproutSyncInputObservation *value = &state->nodes[source][slot];
            value->node_observed = 0;
            value->field_observed = 0;
            value->field_recovery_required = value->seen;
            value->field_recovery_floor = value->highest_seq;
        }
    }
}

void SproutSyncInputStateExpire(SproutSyncInputState *state, uint32_t now, uint32_t frequency)
{
    for (unsigned int source = 0; source < 2U; ++source) {
        for (unsigned int slot = 0; slot < SPROUTSYNC_INPUT_SLOT_COUNT; ++slot) {
            SproutSyncInputObservation *value = &state->nodes[source][slot];
            if (!WithinWindow(value->last_tick, now, frequency)) value->node_observed = 0;
            if (!WithinWindow(value->field_tick, now, frequency)) value->field_observed = 0;
        }
    }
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
            value->node_observed = value->field_observed = 0;
            if (value->candidate_boot_id[0] == '\0') (void)strcpy(value->candidate_boot_id, message->boot_id);
            return SPROUTSYNC_INPUT_CANDIDATE;
        }
        if (value->session_conflict) return SPROUTSYNC_INPUT_CANDIDATE;
        advances_node = message->seq > value->highest_seq;
        if (advances_node && message->uptime_ms < value->last_uptime_ms) {
            value->session_conflict = 1;
            value->node_observed = value->field_observed = 0;
            return SPROUTSYNC_INPUT_COLLISION;
        }
    }
    for (unsigned int i = 0; i < SPROUTSYNC_INPUT_RECEIPTS; ++i) {
        SproutSyncInputReceipt *receipt = &value->receipts[i];
        if (receipt->used && receipt->seq == message->seq) {
            if (receipt->fingerprint == fingerprint) return SPROUTSYNC_INPUT_DUPLICATE;
            value->session_conflict = 1;
            value->node_observed = value->field_observed = 0;
            return SPROUTSYNC_INPUT_COLLISION;
        }
    }
    if (!advances_node && (!affects_field || (value->field_seen && message->seq <= value->field_seq) ||
        (value->field_recovery_required && message->seq <= value->field_recovery_floor))) {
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
        }
    }
    return SPROUTSYNC_INPUT_ACCEPTED;
}
