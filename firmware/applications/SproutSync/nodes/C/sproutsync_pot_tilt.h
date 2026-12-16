#ifndef SPROUTSYNC_POT_TILT_H
#define SPROUTSYNC_POT_TILT_H

#include <stdint.h>

#define SPROUTSYNC_POT_SAMPLE_PERIOD_MS 200U

typedef enum {
    SPROUTSYNC_POT_TILT_UNKNOWN = 0,
    SPROUTSYNC_POT_TILT_UPRIGHT,
    SPROUTSYNC_POT_TILT_TIPPED
} SproutSyncPotTiltState;

/** 用零初始化开始等待有效姿态。 */
typedef struct {
    SproutSyncPotTiltState state;
    SproutSyncPotTiltState candidate;
    uint32_t candidate_since;
    uint32_t last_candidate_tick;
    unsigned int consecutive_upright;
    /* Drops immediately outside the upright band, independently of the 25 s alarm. */
    int upright_ready;
} SproutSyncPotTiltTracker;

/** 更新当前姿态。cosine 为校准姿态与本次重力方向夹角的余弦。
 * 倾倒须连续有效观测至少偏离 45° 满 25 秒，扶正须连续五次偏离不超过 20°。
 * 无效帧、超出允许的采样间隔或两个阈值之间的帧会中止待确认状态。
 * 时钟使用单调内核 tick，支持 uint32_t 回绕。
 */
SproutSyncPotTiltState SproutSyncPotTiltUpdate(SproutSyncPotTiltTracker *tracker, double cosine, int valid,
    uint32_t tick, uint32_t tick_frequency);

#endif
