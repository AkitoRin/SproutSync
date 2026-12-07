/** @file test_c_event_node.c @brief 启用实测范围后的 C 状态/事件编码测试。 */
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "cJSON.h"
#include "sproutsync_mqtt.h"
#include "sproutsync_mpu6050.h"

static int sample_open;
static int publish_count;
static int event_count;
static int state_count;
static int emit_messages;

int SproutSyncMpu6050Init(void) { return 0; }
SproutSyncMpu6050Result SproutSyncMpu6050Read(SproutSyncMpu6050Sample *sample)
{
    assert(sample != NULL);
    sample->accel[0] = 0;
    sample->accel[1] = 0;
    sample->accel[2] = 16384;
    sample->pitch_deg = sample_open ? 80.0f : 0.0f;
    sample->roll_deg = 0.0f;
    return SPROUTSYNC_MPU6050_OK;
}

int SproutSyncMqttPublishPayload(SproutSyncMqtt *mqtt, const char *topic,
    enum QoS qos, const char *payload)
{
    cJSON *root = cJSON_Parse(payload);
    cJSON *data;
    const cJSON *value;
    assert(mqtt != NULL && mqtt->connected && root != NULL);
    ++publish_count;
    data = cJSON_GetObjectItemCaseSensitive(root, "data");
    assert(cJSON_IsObject(data));
    if (strcmp(topic, "sproutsync/v1/state/C") == 0) {
        assert(qos == QOS1);
        ++state_count;
        value = cJSON_GetObjectItemCaseSensitive(data, "coverState");
        assert(cJSON_IsString(value));
        if (!sample_open) {
            assert(strcmp(value->valuestring, state_count >= 3 ? "CLOSED" : "UNKNOWN") == 0);
        } else {
            assert(strcmp(value->valuestring, state_count >= 6 ? "OPEN" : "CLOSED") == 0);
        }
    } else if (strcmp(topic, "sproutsync/v1/event/C") == 0) {
        assert(qos == QOS1);
        value = cJSON_GetObjectItemCaseSensitive(data, "eventCode");
        assert(cJSON_IsString(value) && strcmp(value->valuestring,
            sample_open ? "COVER_OPENED" : "COVER_CLOSED") == 0);
        value = cJSON_GetObjectItemCaseSensitive(data, "coverState");
        assert(cJSON_IsString(value) && strcmp(value->valuestring, sample_open ? "OPEN" : "CLOSED") == 0);
        ++event_count;
    } else {
        assert(strcmp(topic, "sproutsync/v1/telemetry/C") == 0 && qos == QOS0);
    }
    if (emit_messages) printf("JSON %s %s\n", topic, payload);
    cJSON_Delete(root);
    return 0;
}

#include "../../applications/SproutSync/nodes/C/sproutsync_node.c"

int main(int argc, char **argv)
{
    SproutSyncMqtt mqtt = {0};
    uint64_t seq = 0;
    emit_messages = argc == 2 && strcmp(argv[1], "--emit") == 0;
    mqtt.connected = 1;
    assert(SproutSyncNodeStart() == 0);
    assert(SproutSyncNodeHardwareInit() == 0);
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-event", &seq, 1000) == 0);
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-event", &seq, 2000) == 0);
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-event", &seq, 3000) == 0);
    assert(publish_count == 7 && event_count == 1);
    sample_open = 1;
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-event", &seq, 4000) == 0);
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-event", &seq, 5000) == 0);
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-event", &seq, 6000) == 0);
    assert(publish_count == 14 && event_count == 2 && seq == 14);
    puts("PASS C event: configured cover ranges, stable state and event/C encoding");
    return 0;
}
