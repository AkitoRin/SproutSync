/**
 * @file sproutsync_cover_state.h
 * @brief C 节点的盖子姿态状态机。
 *
 * 状态机默认关闭。只有把 C 固定到盖子并将实测阈值写入私有配置后，
 * 才会把姿态转换为 OPEN 或 CLOSED。
 */
#ifndef SPROUTSYNC_COVER_STATE_H
#define SPROUTSYNC_COVER_STATE_H

#ifndef SPROUTSYNC_COVER_STATE_ENABLED
#define SPROUTSYNC_COVER_STATE_ENABLED 0
#endif
#ifndef SPROUTSYNC_COVER_AXIS
#define SPROUTSYNC_COVER_AXIS 0
#endif
#ifndef SPROUTSYNC_COVER_CLOSED_MIN_DEG
#define SPROUTSYNC_COVER_CLOSED_MIN_DEG 0.0f
#endif
#ifndef SPROUTSYNC_COVER_CLOSED_MAX_DEG
#define SPROUTSYNC_COVER_CLOSED_MAX_DEG 0.0f
#endif
#ifndef SPROUTSYNC_COVER_OPEN_MIN_DEG
#define SPROUTSYNC_COVER_OPEN_MIN_DEG 0.0f
#endif
#ifndef SPROUTSYNC_COVER_OPEN_MAX_DEG
#define SPROUTSYNC_COVER_OPEN_MAX_DEG 0.0f
#endif
#ifndef SPROUTSYNC_COVER_STABLE_SAMPLES
#define SPROUTSYNC_COVER_STABLE_SAMPLES 3U
#endif

typedef enum {
    SPROUTSYNC_DETECTED_COVER_UNKNOWN = 0,
    SPROUTSYNC_DETECTED_COVER_OPEN,
    SPROUTSYNC_DETECTED_COVER_CLOSED
} SproutSyncDetectedCoverState;

typedef enum {
    SPROUTSYNC_COVER_AXIS_PITCH = 0,
    SPROUTSYNC_COVER_AXIS_ROLL = 1
} SproutSyncCoverAxis;

typedef enum {
    SPROUTSYNC_COVER_EVENT_NONE = 0,
    SPROUTSYNC_COVER_EVENT_OPENED,
    SPROUTSYNC_COVER_EVENT_CLOSED
} SproutSyncCoverEvent;

typedef struct {
    int enabled;
    SproutSyncCoverAxis axis;
    float closed_min_deg;
    float closed_max_deg;
    float open_min_deg;
    float open_max_deg;
    unsigned int stable_samples;
} SproutSyncCoverConfig;

typedef struct {
    SproutSyncDetectedCoverState stable_state;
    SproutSyncDetectedCoverState candidate_state;
    unsigned int candidate_samples;
} SproutSyncCoverTracker;

void SproutSyncCoverConfigDefault(SproutSyncCoverConfig *config);
int SproutSyncCoverConfigValid(const SproutSyncCoverConfig *config);
void SproutSyncCoverTrackerInit(SproutSyncCoverTracker *tracker);
SproutSyncDetectedCoverState SproutSyncCoverTrackerState(const SproutSyncCoverTracker *tracker);
SproutSyncCoverEvent SproutSyncCoverTrackerUpdate(SproutSyncCoverTracker *tracker,
    const SproutSyncCoverConfig *config, float pitch_deg, float roll_deg, int sample_valid);
const char *SproutSyncDetectedCoverStateName(SproutSyncDetectedCoverState state);
const char *SproutSyncCoverEventName(SproutSyncCoverEvent event);

#endif
