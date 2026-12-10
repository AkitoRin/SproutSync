/** @file sproutsync_node.c @brief A 节点业务钩子；A 当前只发布自己的遥测。 */
#include "sproutsync_mqtt.h"
#include "sproutsync_node_hooks.h"
#include "sproutsync_protocol.h"

#if defined(SPROUTSYNC_NODE_PROFILE_A)
#include "sproutsync_bh1750.h"

int SproutSyncNodeHardwareInit(void)
{
    return SproutSyncBh1750Init();
}

int SproutSyncNodePublishCycle(SproutSyncMqtt *mqtt, const char *boot_id,
    uint64_t *seq, uint64_t uptime_ms)
{
    float lux = 0.0f;
    int valid = (SproutSyncBh1750Read(&lux) == 0);
    return SproutSyncMqttPublishTelemetry(mqtt, boot_id, (*seq)++, uptime_ms, valid, lux);
}

int SproutSyncNodeStart(void)
{
    return 0;
}

int SproutSyncNodeSubscribeInputs(SproutSyncMqtt *mqtt)
{
    (void)mqtt;
    return 0;
}

void SproutSyncNodeMqttDisconnected(void)
{
}
#endif
