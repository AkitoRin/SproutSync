/** Local E53_SC2 posture monitoring. Only the MQTT task publishes its snapshot. */
#ifndef SPROUTSYNC_POT_MONITOR_H
#define SPROUTSYNC_POT_MONITOR_H

#ifdef __has_include
#if __has_include("sproutsync_private_config_c_tilt.h")
#include "sproutsync_private_config_c_tilt.h"
#endif
#endif

#ifndef SPROUTSYNC_POT_TILT_ENABLED
#define SPROUTSYNC_POT_TILT_ENABLED 0
#endif

#if SPROUTSYNC_POT_TILT_ENABLED
#include "sproutsync_mpu6050.h"
#include "sproutsync_pot_tilt.h"

typedef struct {
    SproutSyncMpu6050Result result;
    SproutSyncMpu6050Sample sample;
    SproutSyncPotTiltState state;
    int upright_ready;
    SproutSyncMpu6050Sample confirmed_pose;
} SproutSyncPotSnapshot;

int SproutSyncPotMonitorStart(void);
void SproutSyncPotMonitorSnapshot(SproutSyncPotSnapshot *snapshot);
#endif

#endif
