/** @file test_cover_state.c @brief C 盖子状态机主机测试。 */
#include <assert.h>
#include <stdio.h>
#include "../../applications/SproutSync/nodes/C/sproutsync_cover_state.c"

int main(void)
{
    SproutSyncCoverConfig config = {1, SPROUTSYNC_COVER_AXIS_PITCH, -5.0f, 5.0f, 70.0f, 110.0f, 3U};
    SproutSyncCoverTracker tracker;
    SproutSyncCoverTrackerInit(&tracker);
    assert(SproutSyncCoverConfigValid(&config));
    assert(SproutSyncCoverTrackerState(&tracker) == SPROUTSYNC_DETECTED_COVER_UNKNOWN);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, 0.0f, 0.0f, 1) == SPROUTSYNC_COVER_EVENT_NONE);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, 1.0f, 0.0f, 1) == SPROUTSYNC_COVER_EVENT_NONE);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, -1.0f, 0.0f, 1) == SPROUTSYNC_COVER_EVENT_CLOSED);
    assert(SproutSyncCoverTrackerState(&tracker) == SPROUTSYNC_DETECTED_COVER_CLOSED);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, 80.0f, 0.0f, 1) == SPROUTSYNC_COVER_EVENT_NONE);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, 81.0f, 0.0f, 1) == SPROUTSYNC_COVER_EVENT_NONE);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, 82.0f, 0.0f, 1) == SPROUTSYNC_COVER_EVENT_OPENED);
    assert(SproutSyncCoverTrackerState(&tracker) == SPROUTSYNC_DETECTED_COVER_OPEN);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, 40.0f, 0.0f, 1) == SPROUTSYNC_COVER_EVENT_NONE);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, 41.0f, 0.0f, 1) == SPROUTSYNC_COVER_EVENT_NONE);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, 42.0f, 0.0f, 1) == SPROUTSYNC_COVER_EVENT_NONE);
    assert(SproutSyncCoverTrackerState(&tracker) == SPROUTSYNC_DETECTED_COVER_UNKNOWN);
    assert(SproutSyncCoverTrackerUpdate(&tracker, &config, 0.0f, 0.0f, 0) == SPROUTSYNC_COVER_EVENT_NONE);
    assert(SproutSyncCoverTrackerState(&tracker) == SPROUTSYNC_DETECTED_COVER_UNKNOWN);
    config.open_min_deg = 0.0f;
    assert(!SproutSyncCoverConfigValid(&config));
    puts("PASS cover state: configured ranges, debounce, unknown and invalid samples");
    return 0;
}
