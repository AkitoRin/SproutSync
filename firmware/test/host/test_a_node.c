/**
 * @file test_a_node.c
 * @brief A 节点多传感器 JSON 编码与内存分配故障注入测试。
 */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cJSON.h"
#include "sproutsync_bh1750.h"
#include "sproutsync_mqtt.h"
#include "sproutsync_sht30.h"
#include "sproutsync_soil_adc.h"

static int publish_count;
static int emit_messages;
static int publish_failure;
static int lux_rc;
static float lux_value = 270.8f;
static SproutSyncSoilSample current_soil;
static SproutSyncAirSample current_air;

int SproutSyncBh1750Init(void) { return 0; }
int SproutSyncBh1750Read(float *lux_out)
{
    if (lux_out == NULL || lux_rc != 0) return -1;
    *lux_out = lux_value;
    return 0;
}

int SproutSyncSoilAdcInit(void) { return 0; }
SproutSyncSoilStatus SproutSyncSoilAdcRead(SproutSyncSoilSample *sample)
{
    if (sample == NULL) return SPROUTSYNC_SOIL_INVALID;
    *sample = current_soil;
    return sample->status;
}
const char *SproutSyncSoilQualityName(SproutSyncSoilStatus status)
{
    switch (status) {
        case SPROUTSYNC_SOIL_OK: return "ok";
        case SPROUTSYNC_SOIL_CALIBRATING: return "calibrating";
        case SPROUTSYNC_SOIL_NOT_INSTALLED: return "not_installed";
        default: return "invalid";
    }
}

int SproutSyncSht30Init(void) { return 0; }
SproutSyncAirStatus SproutSyncSht30Read(SproutSyncAirSample *sample)
{
    if (sample == NULL) return SPROUTSYNC_AIR_INVALID;
    *sample = current_air;
    return sample->status;
}
const char *SproutSyncAirQualityName(SproutSyncAirStatus status)
{
    switch (status) {
        case SPROUTSYNC_AIR_OK: return "ok";
        case SPROUTSYNC_AIR_NOT_INSTALLED: return "not_installed";
        default: return "invalid";
    }
}

int SproutSyncMqttPublishPayload(SproutSyncMqtt *mqtt, const char *topic,
    enum QoS qos, const char *payload)
{
    cJSON *root;
    const cJSON *sender;
    assert(mqtt != NULL && mqtt->connected);
    assert(topic != NULL && strcmp(topic, "sproutsync/v1/telemetry/A") == 0);
    assert(qos == QOS0);
    assert(payload != NULL && strlen(payload) <= 768U);
    ++publish_count;
    root = cJSON_Parse(payload);
    assert(root != NULL);
    sender = cJSON_GetObjectItemCaseSensitive(root, "senderId");
    assert(cJSON_IsString(sender) && strcmp(sender->valuestring, "A") == 0);
    cJSON_Delete(root);
    if (emit_messages) printf("JSON %s %s\n", topic, payload);
    return publish_failure ? -1 : 0;
}

#include "../../applications/SproutSync/nodes/A/sproutsync_node.c"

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

static void TestAllocationFailures(void)
{
    cJSON_Hooks hooks = {TestAllocate, TestFree};
    SproutSyncNodeASnapshot snap = {0};
    snap.lux_valid = 1;
    snap.lux = 250.5f;
    snap.soil.status = SPROUTSYNC_SOIL_OK;
    snap.soil.raw = 1200U;
    snap.soil.moisture_pct = 55.0f;
    snap.air.status = SPROUTSYNC_AIR_OK;
    snap.air.temperature_c = 24.5f;
    snap.air.humidity_pct = 62.0f;

    cJSON_InitHooks(&hooks);
    allocations = 0;
    failure_at = SIZE_MAX;
    {
        char *payload = EncodeNodeATelemetry("boot-a-test", 1, 1000, &snap);
        size_t total = allocations;
        assert(payload != NULL);
        cJSON_free(payload);
        assert(live_allocations == 0U);
        for (size_t i = 0U; i < total; ++i) {
            allocations = 0;
            failure_at = i;
            payload = EncodeNodeATelemetry("boot-a-test", 1, 1000, &snap);
            assert(payload == NULL && live_allocations == 0U);
        }
    }
    cJSON_InitHooks(NULL);
}

int main(int argc, char **argv)
{
    SproutSyncMqtt mqtt = {0};
    uint64_t seq = 0;

    emit_messages = argc == 2 && strcmp(argv[1], "--emit") == 0;
    mqtt.connected = 1;
    assert(SproutSyncNodeHardwareInit() == 0);

    /* 场景 1：SC1 光照正常 + 土壤探头已接但未标定（calibrating 上报真实 raw）+ 无 SHT30 */
    lux_rc = 0;
    lux_value = 270.8f;
    memset(&current_soil, 0, sizeof(current_soil));
    current_soil.status = SPROUTSYNC_SOIL_CALIBRATING;
    current_soil.raw = 1420U;
    current_soil.voltage_v = 2.50f;
    memset(&current_air, 0, sizeof(current_air));
    current_air.status = SPROUTSYNC_AIR_NOT_INSTALLED;
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-a-test", &seq, 10000) == 0);

    /* 场景 2：土壤两点标定生效（ok 上报 raw + moisture_pct） */
    current_soil.status = SPROUTSYNC_SOIL_OK;
    current_soil.raw = 1210U;
    current_soil.moisture_pct = 55.0f;
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-a-test", &seq, 20000) == 0);

    /* 场景 3：换装 E53_IA1 后光照 + 土壤 + 空气温湿度全部就绪 */
    current_air.status = SPROUTSYNC_AIR_OK;
    current_air.temperature_c = 23.6f;
    current_air.humidity_pct = 58.2f;
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-a-test", &seq, 30000) == 0);

    /* 场景 4：全部传感器故障（全 null + invalid 质量，仍须符合契约） */
    lux_rc = -1;
    current_soil.status = SPROUTSYNC_SOIL_INVALID;
    current_air.status = SPROUTSYNC_AIR_INVALID;
    assert(SproutSyncNodePublishCycle(&mqtt, "boot-a-test", &seq, 40000) == 0);

    assert(publish_count == 4 && seq == 4);
    emit_messages = 0;
    TestAllocationFailures();
    puts("PASS A: multi-sensor telemetry JSON (calibrating/ok/air/fault) and OOM safety");
    return 0;
}
