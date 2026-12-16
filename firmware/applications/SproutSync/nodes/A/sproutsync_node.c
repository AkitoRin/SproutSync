/**
 * @file sproutsync_node.c
 * @brief A 节点环境与土壤多传感器遥测采集与契约编码。
 *
 * 组合采集：
 *   1. BH1750 光照（E53_SC1 或 E53_IA1，I2C1 0x23）
 *   2. 电容式土壤湿度 ADC（默认 IO11 / ADC5，支持未标定 calibrating 与两点标定 ok）
 *   3. 可选 SHT30 空气温湿度（默认关闭；换装 E53_IA1 后开启宏即采集）
 */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "sproutsync_mqtt.h"
#include "sproutsync_node_hooks.h"
#include "sproutsync_protocol.h"

#if defined(SPROUTSYNC_NODE_PROFILE_A)
#include "cJSON.h"
#include "sproutsync_bh1750.h"
#include "sproutsync_sht30.h"
#include "sproutsync_soil_adc.h"

#define MAX_JSON_INTEGER UINT64_C(9007199254740991)

typedef struct {
    int lux_valid;
    float lux;
    SproutSyncSoilSample soil;
    SproutSyncAirSample air;
} SproutSyncNodeASnapshot;

static char *EncodeNodeATelemetry(const char *boot_id, uint64_t seq,
    uint64_t uptime_ms, const SproutSyncNodeASnapshot *snapshot)
{
    cJSON *root = NULL;
    cJSON *quality;
    cJSON *data;
    char *payload = NULL;
    int has_soil_raw;
    int has_soil_pct;
    int has_air_values;

    if (boot_id == NULL || boot_id[0] == '\0' || strlen(boot_id) > 63U ||
        seq > MAX_JSON_INTEGER || uptime_ms > MAX_JSON_INTEGER || snapshot == NULL) {
        return NULL;
    }
    if (snapshot->lux_valid && (!isfinite(snapshot->lux) || snapshot->lux < 0.0f)) {
        return NULL;
    }

    has_soil_raw = (snapshot->soil.status == SPROUTSYNC_SOIL_OK ||
        snapshot->soil.status == SPROUTSYNC_SOIL_CALIBRATING);
    has_soil_pct = (snapshot->soil.status == SPROUTSYNC_SOIL_OK);
    if (has_soil_pct && (!isfinite(snapshot->soil.moisture_pct) ||
        snapshot->soil.moisture_pct < 0.0f || snapshot->soil.moisture_pct > 100.0f)) {
        return NULL;
    }

    has_air_values = (snapshot->air.status == SPROUTSYNC_AIR_OK);
    if (has_air_values && (!isfinite(snapshot->air.temperature_c) ||
        !isfinite(snapshot->air.humidity_pct) ||
        snapshot->air.humidity_pct < 0.0f || snapshot->air.humidity_pct > 100.0f)) {
        return NULL;
    }

    root = cJSON_CreateObject();
    if (root == NULL) {
        return NULL;
    }
    if (cJSON_AddNumberToObject(root, SPROUTSYNC_FIELD_SCHEMA_VERSION, SPROUTSYNC_SCHEMA_VERSION) == NULL ||
        cJSON_AddStringToObject(root, SPROUTSYNC_FIELD_KIND, SPROUTSYNC_KIND_TELEMETRY) == NULL ||
        cJSON_AddStringToObject(root, SPROUTSYNC_FIELD_SENDER_ID, SPROUTSYNC_NODE_ID) == NULL ||
        cJSON_AddStringToObject(root, SPROUTSYNC_FIELD_BOOT_ID, boot_id) == NULL ||
        cJSON_AddNumberToObject(root, SPROUTSYNC_FIELD_SEQ, (double)seq) == NULL ||
        cJSON_AddNumberToObject(root, SPROUTSYNC_FIELD_UPTIME_MS, (double)uptime_ms) == NULL ||
        cJSON_AddStringToObject(root, SPROUTSYNC_FIELD_SOURCE, SPROUTSYNC_SOURCE_REAL) == NULL) {
        goto cleanup;
    }

    quality = cJSON_AddObjectToObject(root, SPROUTSYNC_FIELD_QUALITY);
    data = cJSON_AddObjectToObject(root, SPROUTSYNC_FIELD_DATA);
    if (quality == NULL || data == NULL) {
        goto cleanup;
    }

    if (cJSON_AddStringToObject(quality, "lux",
            snapshot->lux_valid ? SPROUTSYNC_QUALITY_OK : SPROUTSYNC_QUALITY_INVALID) == NULL ||
        cJSON_AddStringToObject(quality, "soil",
            SproutSyncSoilQualityName(snapshot->soil.status)) == NULL ||
        cJSON_AddStringToObject(quality, "air",
            SproutSyncAirQualityName(snapshot->air.status)) == NULL) {
        goto cleanup;
    }

    if (snapshot->lux_valid) {
        if (cJSON_AddNumberToObject(data, "lux", snapshot->lux) == NULL) {
            goto cleanup;
        }
    } else {
        if (cJSON_AddNullToObject(data, "lux") == NULL) {
            goto cleanup;
        }
    }

    if (has_soil_raw) {
        if (cJSON_AddNumberToObject(data, "soilRaw", (double)snapshot->soil.raw) == NULL) {
            goto cleanup;
        }
    } else {
        if (cJSON_AddNullToObject(data, "soilRaw") == NULL) {
            goto cleanup;
        }
    }

    if (has_soil_pct) {
        if (cJSON_AddNumberToObject(data, "soilMoisturePct", snapshot->soil.moisture_pct) == NULL) {
            goto cleanup;
        }
    } else {
        if (cJSON_AddNullToObject(data, "soilMoisturePct") == NULL) {
            goto cleanup;
        }
    }

    if (has_air_values) {
        if (cJSON_AddNumberToObject(data, "temperatureC", snapshot->air.temperature_c) == NULL ||
            cJSON_AddNumberToObject(data, "humidityPct", snapshot->air.humidity_pct) == NULL) {
            goto cleanup;
        }
    } else {
        if (cJSON_AddNullToObject(data, "temperatureC") == NULL ||
            cJSON_AddNullToObject(data, "humidityPct") == NULL) {
            goto cleanup;
        }
    }

    payload = cJSON_PrintUnformatted(root);

cleanup:
    cJSON_Delete(root);
    return payload;
}

static void LogNodeASnapshot(const SproutSyncNodeASnapshot *snapshot, uint64_t seq)
{
    printf("[SproutSync][A] lux=%s(%.1f) soil=%s(raw=%u,v=%.2fV,pct=%.1f) air=%s(t=%.1f,rh=%.1f) seq=%llu\r\n",
        snapshot->lux_valid ? "ok" : "invalid",
        snapshot->lux_valid ? snapshot->lux : 0.0f,
        SproutSyncSoilQualityName(snapshot->soil.status),
        (unsigned int)snapshot->soil.raw,
        snapshot->soil.voltage_v,
        snapshot->soil.moisture_pct,
        SproutSyncAirQualityName(snapshot->air.status),
        snapshot->air.temperature_c,
        snapshot->air.humidity_pct,
        (unsigned long long)seq);
}

int SproutSyncNodeHardwareInit(void)
{
    int bh1750_rc = SproutSyncBh1750Init();
    int soil_rc = SproutSyncSoilAdcInit();
    int sht30_rc = SproutSyncSht30Init();

    printf("[SproutSync][A] init bh1750=%s soil_adc=%s sht30=%s\r\n",
        bh1750_rc == 0 ? "ok" : "failed",
        soil_rc == 0 ? "ok" : "failed",
        sht30_rc == 0 ? "ok" : "failed");
    /* 任一传感器局部故障时不阻断联网，后续按周期重试并以 quality 如实上报。 */
    return 0;
}

int SproutSyncNodePublishCycle(SproutSyncMqtt *mqtt, const char *boot_id,
    uint64_t *seq, uint64_t uptime_ms)
{
    SproutSyncNodeASnapshot snapshot;
    char *payload;
    int rc;

    if (mqtt == NULL || !mqtt->connected || boot_id == NULL || seq == NULL ||
        *seq >= MAX_JSON_INTEGER || uptime_ms > MAX_JSON_INTEGER) {
        return -1;
    }

    (void)memset(&snapshot, 0, sizeof(snapshot));
    snapshot.lux_valid = (SproutSyncBh1750Read(&snapshot.lux) == 0 &&
        isfinite(snapshot.lux) && snapshot.lux >= 0.0f);
    if (!snapshot.lux_valid) {
        /* I2C 瞬时错误后尝试重新唤醒一次，仍失败则本周期报 invalid。 */
        if (SproutSyncBh1750Init() == 0 && SproutSyncBh1750Read(&snapshot.lux) == 0 &&
            isfinite(snapshot.lux) && snapshot.lux >= 0.0f) {
            snapshot.lux_valid = 1;
        }
    }
    (void)SproutSyncSoilAdcRead(&snapshot.soil);
    (void)SproutSyncSht30Read(&snapshot.air);

    LogNodeASnapshot(&snapshot, *seq);

    payload = EncodeNodeATelemetry(boot_id, (*seq)++, uptime_ms, &snapshot);
    if (payload == NULL) {
        return -1;
    }
    rc = SproutSyncMqttPublishPayload(mqtt, SPROUTSYNC_TELEMETRY_TOPIC, QOS0, payload);
    cJSON_free(payload);
    return rc;
}

int SproutSyncNodeStart(void)
{
    return 0;
}

int SproutSyncNodeSubscribeInputs(SproutSyncMqtt *mqtt)
{
    return mqtt == NULL ? -1 : 0;
}

void SproutSyncNodeMqttDisconnected(void)
{
}
#endif
