/** @file sproutsync_cover_state.c @brief C 盖子姿态分类、防抖和事件生成。 */
#include <math.h>
#include <stddef.h>
#include "sproutsync_cover_state.h"

void SproutSyncCoverConfigDefault(SproutSyncCoverConfig *config)
{
    if (config == NULL) return;
    config->enabled = SPROUTSYNC_COVER_STATE_ENABLED;
    config->axis = (SproutSyncCoverAxis)SPROUTSYNC_COVER_AXIS;
    config->closed_min_deg = SPROUTSYNC_COVER_CLOSED_MIN_DEG;
    config->closed_max_deg = SPROUTSYNC_COVER_CLOSED_MAX_DEG;
    config->open_min_deg = SPROUTSYNC_COVER_OPEN_MIN_DEG;
    config->open_max_deg = SPROUTSYNC_COVER_OPEN_MAX_DEG;
    config->stable_samples = SPROUTSYNC_COVER_STABLE_SAMPLES;
}

int SproutSyncCoverConfigValid(const SproutSyncCoverConfig *config)
{
    if (config == NULL || !config->enabled ||
        (config->axis != SPROUTSYNC_COVER_AXIS_PITCH && config->axis != SPROUTSYNC_COVER_AXIS_ROLL) ||
        config->stable_samples == 0U || config->stable_samples > 100U) return 0;
    if (!isfinite(config->closed_min_deg) || !isfinite(config->closed_max_deg) ||
        !isfinite(config->open_min_deg) || !isfinite(config->open_max_deg) ||
        config->closed_min_deg > config->closed_max_deg || config->open_min_deg > config->open_max_deg) return 0;
    if (config->closed_min_deg < -180.0f || config->closed_max_deg > 180.0f ||
        config->open_min_deg < -180.0f || config->open_max_deg > 180.0f) return 0;
    return config->closed_max_deg < config->open_min_deg || config->open_max_deg < config->closed_min_deg;
}

void SproutSyncCoverTrackerInit(SproutSyncCoverTracker *tracker)
{
    if (tracker == NULL) return;
    tracker->stable_state = SPROUTSYNC_DETECTED_COVER_UNKNOWN;
    tracker->candidate_state = SPROUTSYNC_DETECTED_COVER_UNKNOWN;
    tracker->candidate_samples = 0U;
}

SproutSyncDetectedCoverState SproutSyncCoverTrackerState(const SproutSyncCoverTracker *tracker)
{
    return tracker == NULL ? SPROUTSYNC_DETECTED_COVER_UNKNOWN : tracker->stable_state;
}

static SproutSyncDetectedCoverState Classify(const SproutSyncCoverConfig *config,
    float pitch_deg, float roll_deg)
{
    float value = config->axis == SPROUTSYNC_COVER_AXIS_PITCH ? pitch_deg : roll_deg;
    int closed = value >= config->closed_min_deg && value <= config->closed_max_deg;
    int open = value >= config->open_min_deg && value <= config->open_max_deg;
    if (closed == open) return SPROUTSYNC_DETECTED_COVER_UNKNOWN;
    return closed ? SPROUTSYNC_DETECTED_COVER_CLOSED : SPROUTSYNC_DETECTED_COVER_OPEN;
}

SproutSyncCoverEvent SproutSyncCoverTrackerUpdate(SproutSyncCoverTracker *tracker,
    const SproutSyncCoverConfig *config, float pitch_deg, float roll_deg, int sample_valid)
{
    SproutSyncDetectedCoverState next;
    if (tracker == NULL) return SPROUTSYNC_COVER_EVENT_NONE;
    if (!SproutSyncCoverConfigValid(config) || !sample_valid ||
        !isfinite(pitch_deg) || !isfinite(roll_deg)) {
        tracker->stable_state = SPROUTSYNC_DETECTED_COVER_UNKNOWN;
        tracker->candidate_state = SPROUTSYNC_DETECTED_COVER_UNKNOWN;
        tracker->candidate_samples = 0U;
        return SPROUTSYNC_COVER_EVENT_NONE;
    }
    next = Classify(config, pitch_deg, roll_deg);
    if (next != tracker->candidate_state) {
        tracker->candidate_state = next;
        tracker->candidate_samples = 1U;
    } else if (tracker->candidate_samples < config->stable_samples) {
        ++tracker->candidate_samples;
    }
    if (tracker->candidate_samples < config->stable_samples || tracker->stable_state == next) {
        return SPROUTSYNC_COVER_EVENT_NONE;
    }
    tracker->stable_state = next;
    if (next == SPROUTSYNC_DETECTED_COVER_OPEN) return SPROUTSYNC_COVER_EVENT_OPENED;
    if (next == SPROUTSYNC_DETECTED_COVER_CLOSED) return SPROUTSYNC_COVER_EVENT_CLOSED;
    return SPROUTSYNC_COVER_EVENT_NONE;
}

const char *SproutSyncDetectedCoverStateName(SproutSyncDetectedCoverState state)
{
    switch (state) {
        case SPROUTSYNC_DETECTED_COVER_OPEN: return "OPEN";
        case SPROUTSYNC_DETECTED_COVER_CLOSED: return "CLOSED";
        default: return "UNKNOWN";
    }
}

const char *SproutSyncCoverEventName(SproutSyncCoverEvent event)
{
    switch (event) {
        case SPROUTSYNC_COVER_EVENT_OPENED: return "COVER_OPENED";
        case SPROUTSYNC_COVER_EVENT_CLOSED: return "COVER_CLOSED";
        default: return NULL;
    }
}
