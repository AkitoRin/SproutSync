/**
 * @file test_c_node.c
 * @brief C 节点 JSON 编码主机测试；不连接 MQTT、不访问 MPU6050。
 *
 * 用固定的姿态替身检查 Topic、QoS、字段和序号；传感器真机读取仍需固定
 * SDK 编译和 E53_SC2 烧录后验证。
 */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cJSON.h"
#include "sproutsync_mqtt.h"
#include "sproutsync_mpu6050.h"

static int publish_count;
static char last_topic[64];
static enum QoS last_qos;
static int read_valid = 1;
static int emit_messages;
static int publish_failure;

int SproutSyncMpu6050Init(void) { return 0; }
SproutSyncMpu6050Result SproutSyncMpu6050Read(SproutSyncMpu6050Sample *sample)
{
    if (sample == NULL) return SPROUTSYNC_MPU6050_BAD_ARGUMENT;
    if (!read_valid) return SPROUTSYNC_MPU6050_I2C_ERROR;
    sample->accel[0] = 100;
    sample->accel[1] = 200;
    sample->accel[2] = 16000;
    sample->pitch_deg = 1.25f;
    sample->roll_deg = 2.50f;
    return SPROUTSYNC_MPU6050_OK;
}

int SproutSyncMqttPublishPayload(SproutSyncMqtt *mqtt, const char *topic,
    enum QoS qos, const char *payload)
{
    cJSON *root;
    cJSON *data;
    cJSON *quality;
    const cJSON *value;
    assert(mqtt->connected);
    assert(topic != NULL && payload != NULL);
    ++publish_count;
    (void)snprintf(last_topic, sizeof(last_topic), "%s", topic);
    last_qos = qos;
    root = cJSON_Parse(payload);
    assert(root != NULL);
    value = cJSON_GetObjectItemCaseSensitive(root, "senderId");
    assert(cJSON_IsString(value) && strcmp(value->valuestring, "C") == 0);
    value = cJSON_GetObjectItemCaseSensitive(root, "source");
    assert(cJSON_IsString(value) && strcmp(value->valuestring, "REAL") == 0);
    data = cJSON_GetObjectItemCaseSensitive(root, "data");
    quality = cJSON_GetObjectItemCaseSensitive(root, "quality");
    assert(cJSON_IsObject(data) && cJSON_IsObject(quality));
    value = cJSON_GetObjectItemCaseSensitive(quality, "imu");
    assert(cJSON_IsString(value) && strcmp(value->valuestring, read_valid ? "ok" : "invalid") == 0);
    value = cJSON_GetObjectItemCaseSensitive(root, "seq");
    assert(cJSON_IsNumber(value) && value->valuedouble == publish_count + 6);
    if (strcmp(topic, "sproutsync/v1/telemetry/C") == 0) {
        assert(qos == QOS0);
        value = cJSON_GetObjectItemCaseSensitive(data, "pitchDeg");
        assert((read_valid && cJSON_IsNumber(value)) || (!read_valid && cJSON_IsNull(value)));
    } else {
        assert(strcmp(topic, "sproutsync/v1/state/C") == 0 && qos == QOS1);
        value = cJSON_GetObjectItemCaseSensitive(data, "coverState");
        assert(cJSON_IsString(value) && strcmp(value->valuestring, "UNKNOWN") == 0);
    }
    cJSON_Delete(root);
    if (emit_messages) printf("JSON %s %s\n", topic, payload);
    return publish_failure ? -1 : 0;
}

#include "../../applications/SproutSync/nodes/C/sproutsync_node.c"

static size_t allocations, live_allocations, failure_at = SIZE_MAX;
static void *TestAllocate(size_t size)
{
    void *pointer;
    if (allocations++ == failure_at) return NULL;
    pointer = malloc(size);
    if (pointer != NULL) ++live_allocations;
    return pointer;
}
static void TestFree(void *pointer)
{
    if (pointer == NULL) return;
    assert(live_allocations > 0U);
    --live_allocations;
    free(pointer);
}

/** 每一个内存分配失败点都不得输出残缺 JSON 或遗留 cJSON 对象。 */
static void TestAllocationFailures(void)
{
    cJSON_Hooks hooks = {TestAllocate, TestFree};
    SproutSyncMpu6050Sample sample = {{0, 0, 16384}, 0.0f, 0.0f};
    cJSON_InitHooks(&hooks);
    for (int state = 0; state <= 1; ++state) {
        for (int valid = 0; valid <= 1; ++valid) {
            allocations = 0; failure_at = SIZE_MAX;
            char *payload = EncodeMessage(state, "boot-c-test", 1, 1000, valid, &sample, NULL);
            assert(payload != NULL);
            size_t total = allocations;
            cJSON_free(payload);
            assert(live_allocations == 0U);
            for (size_t i = 0; i < total; ++i) {
                allocations = 0; failure_at = i;
                payload = EncodeMessage(state, "boot-c-test", 1, 1000, valid, &sample, NULL);
                assert(payload == NULL && live_allocations == 0U);
            }
        }
    }
    cJSON_InitHooks(NULL);
}

int main(int argc, char **argv)
{
    SproutSyncMqtt mqtt = {0};
    uint64_t seq = 7;
    emit_messages = argc == 2 && strcmp(argv[1], "--emit") == 0;
    mqtt.connected = 1;
    assert(SproutSyncNodeHardwareInit() == 0);
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-test", &seq, 1000) == 0);
    assert(publish_count == 2 && seq == 9);
    assert(strcmp(last_topic, "sproutsync/v1/state/C") == 0 && last_qos == QOS1);
    read_valid = 0;
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-test", &seq, 2000) == 0);
    assert(publish_count == 4 && seq == 11);
    emit_messages = 0;
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-test", NULL, 2000) == -1);
    assert(SproutSyncNodePublishCycle(NULL, "boot-c-test", &seq, 2000) == -1);
    uint64_t overflow = MAX_JSON_INTEGER;
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-test", &overflow, 2000) == -1);
    publish_failure = 1;
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-c-test", &seq, 3000) == -1);
    assert(publish_count == 5 && seq == 12); /* 首帧失败后停止本轮，不继续发 state。 */
    TestAllocationFailures();
    puts("PASS C: telemetry/state JSON, Topic/QoS, shared seq, invalid/failed publish, allocation failures");
    return 0;
}
