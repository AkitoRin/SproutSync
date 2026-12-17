#include "sproutsync_pot_tilt.h"

#define TIPPED_MAX_COSINE 0.7071067811865475 /* cos(45°) */
#define UPRIGHT_MIN_COSINE 0.9396926207859084 /* cos(20°) */
#define TIPPED_HOLD_SECONDS 25U
#define UPRIGHT_CONFIRM_SAMPLES 5U
#define MAX_CANDIDATE_GAP_MS (3U * SPROUTSYNC_POT_SAMPLE_PERIOD_MS)

SproutSyncPotTiltState SproutSyncPotTiltUpdate(SproutSyncPotTiltTracker *tracker, double cosine, int valid,
    uint32_t tick, uint32_t tick_frequency)
{
    SproutSyncPotTiltState observed = SPROUTSYNC_POT_TILT_UNKNOWN;
    int confirmed;
    if (!tracker) return SPROUTSYNC_POT_TILT_UNKNOWN;

    if (tick_frequency != 0U && valid && cosine >= -1.0 && cosine <= 1.0) {
        if (cosine <= TIPPED_MAX_COSINE) observed = SPROUTSYNC_POT_TILT_TIPPED;
        else if (cosine >= UPRIGHT_MIN_COSINE) observed = SPROUTSYNC_POT_TILT_UPRIGHT;
    }

    int gap = (uint64_t)(uint32_t)(tick - tracker->last_candidate_tick) * 1000U >
        (uint64_t)tick_frequency * MAX_CANDIDATE_GAP_MS;
    if (observed != SPROUTSYNC_POT_TILT_UPRIGHT || gap) {
        tracker->consecutive_upright = 0U;
        tracker->upright_ready = 0;
    }
    if (observed == SPROUTSYNC_POT_TILT_UNKNOWN) {
        tracker->candidate = SPROUTSYNC_POT_TILT_UNKNOWN;
        return tracker->state;
    }

    if (observed != tracker->candidate || gap) {
        tracker->candidate = observed;
        tracker->candidate_since = tick;
    }
    tracker->last_candidate_tick = tick;

    if (observed == SPROUTSYNC_POT_TILT_TIPPED) {
        confirmed = (uint32_t)(tick - tracker->candidate_since) >= (uint64_t)tick_frequency * TIPPED_HOLD_SECONDS;
    } else {
        if (tracker->consecutive_upright < UPRIGHT_CONFIRM_SAMPLES) ++tracker->consecutive_upright;
        tracker->upright_ready = tracker->consecutive_upright == UPRIGHT_CONFIRM_SAMPLES;
        confirmed = tracker->upright_ready;
    }
    if (confirmed) {
        tracker->state = observed;
    }
    return tracker->state;
}
