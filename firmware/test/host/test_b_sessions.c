#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "sproutsync_input_state.h"

static SproutSyncInputState state;
static uint32_t tick_base;

static SproutSyncInputMessage Message(SproutSyncInputKind kind, const char *boot, uint64_t seq)
{
    SproutSyncInputMessage message = {0};
    message.kind = kind;
    message.source = SPROUTSYNC_INPUT_REAL;
    message.seq = seq;
    message.uptime_ms = seq * 1000U;
    (void)strcpy(message.boot_id, boot);
    return message;
}

static SproutSyncInputOutcome Apply(SproutSyncInputMessage *message, uint32_t time, int retained)
{
    uint32_t tick = tick_base + time;
    return SproutSyncInputStateApplyWithSessions(&state, message, message->seq, retained, tick, tick, 1000U, 45000U);
}

static void TestA(void)
{
    SproutSyncInputObservation *a = &state.nodes[SPROUTSYNC_INPUT_REAL][SPROUTSYNC_INPUT_A_SLOT];
    SproutSyncInputMessage old = Message(SPROUTSYNC_INPUT_A_TELEMETRY, "old-a", 100U);
    SproutSyncInputMessage next = Message(SPROUTSYNC_INPUT_A_TELEMETRY, "new-a", 1U);
    tick_base = UINT32_MAX - 30000U;
    SproutSyncInputStateInit(&state);
    old.lux_present = old.lux_valid = next.lux_present = next.lux_valid = 1;
    next.soil_pct_present = next.soil_pct_valid = 1;
    next.soil_moisture_pct = 24.0;
    assert(Apply(&old, 0U, 0) == SPROUTSYNC_INPUT_ACCEPTED);
    assert(Apply(&next, 1000U, 0) == SPROUTSYNC_INPUT_CANDIDATE);
    assert(a->session_conflict && !a->field_observed);

    /* Recent old-session frames extend the adoption deadline, even after conflict. */
    old.seq++;
    old.uptime_ms += 1000U;
    assert(Apply(&old, 10000U, 0) == SPROUTSYNC_INPUT_CANDIDATE);
    assert(Apply(&next, 45001U, 1) == SPROUTSYNC_INPUT_RETAINED);
    assert(Apply(&next, 45001U, 0) == SPROUTSYNC_INPUT_CANDIDATE);
    assert(Apply(&next, 55001U, 0) == SPROUTSYNC_INPUT_CANDIDATE);
    next.seq++;
    next.uptime_ms += 1000U;
    assert(Apply(&next, 55002U, 0) == SPROUTSYNC_INPUT_ACCEPTED);
    assert(!a->session_conflict && a->highest_seq == 2U && a->soil_observed && a->soil_seq == 2U);
    assert(strcmp(a->boot_id, "new-a") == 0 && a->field_observed);
    assert(Apply(&old, 55003U, 0) == SPROUTSYNC_INPUT_OLD);

    SproutSyncInputMessage candidate = Message(SPROUTSYNC_INPUT_A_TELEMETRY, "swapped-a", 0U);
    candidate.lux_present = candidate.lux_valid = 1;
    assert(Apply(&candidate, 55004U, 0) == SPROUTSYNC_INPUT_CANDIDATE);
    SproutSyncInputStateAcceptSessions(&state, tick_base + 55005U, 1000U);
    assert(strcmp(a->boot_id, "swapped-a") == 0 && a->field_observed && a->field_seq == 0U);
    assert(!a->soil_observed);
}

static void TestC(void)
{
    SproutSyncInputObservation *cover = &state.nodes[SPROUTSYNC_INPUT_REAL][SPROUTSYNC_INPUT_C_COVER_SLOT];
    SproutSyncInputObservation *angle = &state.nodes[SPROUTSYNC_INPUT_REAL][SPROUTSYNC_INPUT_C_ANGLE_SLOT];
    SproutSyncInputMessage pot = Message(SPROUTSYNC_INPUT_C_EVENT, "old-c", 4U);
    SproutSyncInputMessage pose = Message(SPROUTSYNC_INPUT_C_TELEMETRY, "old-c", 8U);
    SproutSyncInputMessage snapshot = Message(SPROUTSYNC_INPUT_C_STATE, "old-c", 5U);
    tick_base = 0U;
    SproutSyncInputStateInit(&state);
    (void)strcpy(pot.event_code, "POT_TIPPED");
    snapshot.cover_present = snapshot.imu_valid = 1;
    snapshot.cover_state = SPROUTSYNC_COVER_UNKNOWN;
    assert(Apply(&pot, 0U, 0) == SPROUTSYNC_INPUT_ACCEPTED && cover->pot_tipped);
    assert(Apply(&snapshot, 1000U, 0) == SPROUTSYNC_INPUT_ACCEPTED && cover->pot_tipped && !cover->field_observed);
    assert(Apply(&pose, 20000U, 0) == SPROUTSYNC_INPUT_ACCEPTED);
    SproutSyncInputStateInvalidate(&state);
    assert(cover->pot_tipped);

    pot = Message(SPROUTSYNC_INPUT_C_EVENT, "new-c", 1U);
    (void)strcpy(pot.event_code, "POT_UPRIGHT");
    pose = Message(SPROUTSYNC_INPUT_C_TELEMETRY, "new-c", 2U);
    assert(Apply(&pot, 46000U, 1) == SPROUTSYNC_INPUT_RETAINED && cover->pot_tipped);
    assert(Apply(&pot, 46000U, 0) == SPROUTSYNC_INPUT_CANDIDATE && cover->pot_tipped);
    assert(Apply(&pose, 47000U, 0) == SPROUTSYNC_INPUT_CANDIDATE && cover->pot_tipped);
    assert(cover->session_conflict && angle->session_conflict);
    pose.seq++;
    pose.uptime_ms += 1000U;
    assert(Apply(&pose, 65001U, 0) == SPROUTSYNC_INPUT_ACCEPTED && cover->pot_tipped && !cover->pot_upright);
    assert(!angle->session_conflict && strcmp(angle->boot_id, "new-c") == 0);

    snapshot = Message(SPROUTSYNC_INPUT_C_STATE, "new-c", 4U);
    snapshot.cover_present = snapshot.imu_valid = 1;
    snapshot.pot_upright = 1;
    assert(Apply(&snapshot, 65002U, 0) == SPROUTSYNC_INPUT_ACCEPTED && !cover->pot_tipped && cover->pot_upright);
    snapshot.seq++;
    snapshot.uptime_ms += 1000U;
    snapshot.pot_upright = 0;
    snapshot.cover_state = SPROUTSYNC_COVER_OPEN;
    assert(Apply(&snapshot, 65002U, 0) == SPROUTSYNC_INPUT_ACCEPTED && cover->cover_open);
    SproutSyncInputStateExpire(&state, 100000U, 1000U);
    assert(cover->cover_open && !cover->field_observed);
    snapshot.seq++;
    snapshot.uptime_ms += 1000U;
    snapshot.cover_state = SPROUTSYNC_COVER_CLOSED;
    assert(Apply(&snapshot, 100001U, 0) == SPROUTSYNC_INPUT_ACCEPTED && !cover->cover_open);
}

int main(void)
{
    TestA();
    TestC();
    puts("PASS B input sessions: two fresh frames, 45s per node, tick wrap, manual adoption, tilt and cover latches");
    return 0;
}
