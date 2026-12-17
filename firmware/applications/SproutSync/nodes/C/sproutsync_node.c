/**
 * @file sproutsync_node.c
 * @brief C publishes attitude, cover state and calibrated pot tilt events.
 * The local worker owns the IMU and LEDs when the tilt monitor is enabled.
 */
#include <math.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include "sproutsync_node_hooks.h"
#include "sproutsync_protocol.h"
#include "sproutsync_cover_state.h"

#if defined(SPROUTSYNC_NODE_PROFILE_C)
#include "cJSON.h"
#include "sproutsync_mpu6050.h"
#include "sproutsync_pot_monitor.h"

static SproutSyncCoverConfig cover_config;
static SproutSyncCoverTracker cover_tracker;

#if SPROUTSYNC_POT_TILT_ENABLED
static int pot_monitor_started;
static SproutSyncPotTiltState announced_pot_state;
/* Reannounce the current interlock even if B joined after the last event. */
#define POT_HEARTBEAT_MS 1000ULL
static int guard_sent;
static int guard_valid;
static SproutSyncPotTiltState guard_state;
static uint64_t guard_sent_ms;
#endif

#define MAX_JSON_INTEGER UINT64_C(9007199254740991)

/**
 * 编码 C 遥测或状态；每次分配和字段添加都检查失败，避免发送缺字段的 JSON。
 *
 * @return 调用方负责用 cJSON_free 释放的字符串；参数/分配失败时返回 NULL。
 */
static char *EncodeMessage(int state, const char *boot_id, uint64_t seq,
    uint64_t uptime_ms, int valid, const SproutSyncMpu6050Sample *sample, const char *guard_mode)
{
    cJSON *root = NULL, *quality, *data;
    char *payload = NULL;
    if (boot_id == NULL || boot_id[0] == '\0' || strlen(boot_id) > 63U ||
        seq > MAX_JSON_INTEGER || uptime_ms > MAX_JSON_INTEGER) return NULL;
    if (valid && (sample == NULL || !isfinite(sample->pitch_deg) || !isfinite(sample->roll_deg))) return NULL;
    root = cJSON_CreateObject();
    if (root == NULL) return NULL;
    if (cJSON_AddNumberToObject(root, "schemaVersion", SPROUTSYNC_SCHEMA_VERSION) == NULL ||
        cJSON_AddStringToObject(root, "kind", state ? "state" : "telemetry") == NULL ||
        cJSON_AddStringToObject(root, "senderId", SPROUTSYNC_NODE_ID) == NULL ||
        cJSON_AddStringToObject(root, "bootId", boot_id) == NULL ||
        cJSON_AddNumberToObject(root, "seq", (double)seq) == NULL ||
        cJSON_AddNumberToObject(root, "uptimeMs", (double)uptime_ms) == NULL ||
        cJSON_AddStringToObject(root, "source", SPROUTSYNC_SOURCE_REAL) == NULL) goto cleanup;
    quality = cJSON_AddObjectToObject(root, "quality");
    data = cJSON_AddObjectToObject(root, "data");
    if (quality == NULL || data == NULL || cJSON_AddStringToObject(quality, "imu",
        valid ? SPROUTSYNC_QUALITY_OK : SPROUTSYNC_QUALITY_INVALID) == NULL) goto cleanup;
    if (state) {
        if (cJSON_AddStringToObject(data, "coverState",
            SproutSyncDetectedCoverStateName(SproutSyncCoverTrackerState(&cover_tracker))) == NULL) goto cleanup;
        if (guard_mode != NULL &&
            (cJSON_AddStringToObject(quality, "potTilt", valid ? "ok" : "invalid") == NULL ||
             cJSON_AddStringToObject(data, "safetyMode", guard_mode) == NULL ||
             cJSON_AddStringToObject(data, "faultCode",
                 strcmp(guard_mode, "MAINT") == 0 ? "POT_TIPPED" : "NONE") == NULL)) goto cleanup;
    } else if (valid) {
        if (cJSON_AddNumberToObject(data, "pitchDeg", sample->pitch_deg) == NULL ||
            cJSON_AddNumberToObject(data, "rollDeg", sample->roll_deg) == NULL) goto cleanup;
    } else {
        if (cJSON_AddNullToObject(data, "pitchDeg") == NULL ||
            cJSON_AddNullToObject(data, "rollDeg") == NULL) goto cleanup;
    }
    payload = cJSON_PrintUnformatted(root);
cleanup:
    cJSON_Delete(root);
    return payload;
}

static char *EncodeEventMessage(const char *boot_id, uint64_t seq, uint64_t uptime_ms,
    const SproutSyncMpu6050Sample *sample, const char *cover_state, const char *event_code)
{
    cJSON *root = NULL, *quality, *data;
    char *payload = NULL;
    if (boot_id == NULL || boot_id[0] == '\0' || event_code == NULL || event_code[0] == '\0' || strlen(boot_id) > 63U ||
        seq > MAX_JSON_INTEGER || uptime_ms > MAX_JSON_INTEGER || sample == NULL ||
        !isfinite(sample->pitch_deg) || !isfinite(sample->roll_deg)) return NULL;
    root = cJSON_CreateObject();
    if (root == NULL) return NULL;
    if (cJSON_AddNumberToObject(root, "schemaVersion", SPROUTSYNC_SCHEMA_VERSION) == NULL ||
        cJSON_AddStringToObject(root, "kind", SPROUTSYNC_KIND_EVENT) == NULL ||
        cJSON_AddStringToObject(root, "senderId", SPROUTSYNC_NODE_ID) == NULL ||
        cJSON_AddStringToObject(root, "bootId", boot_id) == NULL ||
        cJSON_AddNumberToObject(root, "seq", (double)seq) == NULL ||
        cJSON_AddNumberToObject(root, "uptimeMs", (double)uptime_ms) == NULL ||
        cJSON_AddStringToObject(root, "source", SPROUTSYNC_SOURCE_REAL) == NULL) goto cleanup;
    quality = cJSON_AddObjectToObject(root, "quality");
    data = cJSON_AddObjectToObject(root, "data");
    if (quality == NULL || data == NULL || cJSON_AddStringToObject(quality, "imu", SPROUTSYNC_QUALITY_OK) == NULL ||
        cJSON_AddStringToObject(data, "eventCode", event_code) == NULL ||
        cJSON_AddNumberToObject(data, "pitchDeg", sample->pitch_deg) == NULL ||
        cJSON_AddNumberToObject(data, "rollDeg", sample->roll_deg) == NULL) goto cleanup;
    if (cover_state != NULL && cJSON_AddStringToObject(data, "coverState", cover_state) == NULL) goto cleanup;
    payload = cJSON_PrintUnformatted(root);
cleanup:
    cJSON_Delete(root);
    return payload;
}

/** 生成并同步发送一帧；只有本函数调用期间借用 payload，不留下悬空指针。 */
static int PublishMessage(SproutSyncMqtt *mqtt, int state, const char *boot_id,
    uint64_t seq, uint64_t uptime_ms, int valid, const SproutSyncMpu6050Sample *sample, const char *guard_mode)
{
    char *payload = EncodeMessage(state, boot_id, seq, uptime_ms, valid, sample, guard_mode);
    int result;
    if (payload == NULL) return -1;
    result = SproutSyncMqttPublishPayload(mqtt,
        state ? SPROUTSYNC_STATE_TOPIC : SPROUTSYNC_TELEMETRY_TOPIC,
        state ? QOS1 : QOS0, payload);
    cJSON_free(payload);
    return result;
}

static int PublishEventMessage(SproutSyncMqtt *mqtt, const char *boot_id, uint64_t seq,
    uint64_t uptime_ms, const SproutSyncMpu6050Sample *sample,
    const char *cover_state, const char *event_code)
{
    char *payload = EncodeEventMessage(boot_id, seq, uptime_ms, sample, cover_state, event_code);
    int result;
    if (payload == NULL) return -1;
    result = SproutSyncMqttPublishPayload(mqtt, SPROUTSYNC_EVENT_TOPIC, QOS1, payload);
    cJSON_free(payload);
    return result;
}

int SproutSyncNodeStart(void)
{
    SproutSyncCoverConfigDefault(&cover_config);
    SproutSyncCoverTrackerInit(&cover_tracker);
#if SPROUTSYNC_POT_TILT_ENABLED
    pot_monitor_started = SproutSyncPotMonitorStart() == 0;
    if (!pot_monitor_started) printf("[SproutSync][C] potTilt=worker_start_failed\r\n");
#endif
    return 0;
}

int SproutSyncNodeHardwareInit(void)
{
#if SPROUTSYNC_POT_TILT_ENABLED
    if (pot_monitor_started) return 0;
#endif
    int result = SproutSyncMpu6050Init();
    printf("[SproutSync][C] MPU6050 init=%s cover=%s detection=%s\r\n", result == 0 ? "ok" : "failed",
        SproutSyncDetectedCoverStateName(SproutSyncCoverTrackerState(&cover_tracker)),
        SproutSyncCoverConfigValid(&cover_config) ? "enabled" : "disabled");
    /* 初始化失败时仍联网，后续采样由驱动重试并按实际情况上报质量。 */
    return 0;
}

/** 每轮记录原始计数或错误原因，只有有效样本显示角度。 */
static void LogImuSample(SproutSyncMpu6050Result result, const SproutSyncMpu6050Sample *sample, uint64_t seq)
{
    const char *reason;
    if (result == SPROUTSYNC_MPU6050_OK) {
        printf("[SproutSync][C] imu=ok raw=%d,%d,%d pitch=%.2f roll=%.2f seq=%llu\r\n",
            (int)sample->accel[0], (int)sample->accel[1], (int)sample->accel[2],
            sample->pitch_deg, sample->roll_deg, (unsigned long long)seq);
        return;
    }
    switch (result) {
        case SPROUTSYNC_MPU6050_INIT_ERROR: reason = "init"; break;
        case SPROUTSYNC_MPU6050_I2C_ERROR: reason = "i2c"; break;
        case SPROUTSYNC_MPU6050_ACCEL_RANGE: reason = "accel_range"; break;
        case SPROUTSYNC_MPU6050_ACCEL_SATURATED: reason = "accel_saturated"; break;
        case SPROUTSYNC_MPU6050_ANGLE_ERROR: reason = "angle"; break;
        default: reason = "argument"; break;
    }
    if (result == SPROUTSYNC_MPU6050_ACCEL_RANGE || result == SPROUTSYNC_MPU6050_ACCEL_SATURATED ||
        result == SPROUTSYNC_MPU6050_ANGLE_ERROR) {
        printf("[SproutSync][C] imu=invalid reason=%s raw=%d,%d,%d seq=%llu\r\n",
            reason, (int)sample->accel[0], (int)sample->accel[1], (int)sample->accel[2],
            (unsigned long long)seq);
    } else {
        printf("[SproutSync][C] imu=invalid reason=%s seq=%llu\r\n", reason, (unsigned long long)seq);
    }
}

int SproutSyncNodePublishCycle(SproutSyncMqtt *mqtt, const char *boot_id,
    uint64_t *seq, uint64_t uptime_ms)
{
    SproutSyncMpu6050Sample sample = {0};
    SproutSyncMpu6050Result result;
    int valid;
    SproutSyncCoverEvent event;
    SproutSyncDetectedCoverState cover_state;
    if (mqtt == NULL || !mqtt->connected || boot_id == NULL || seq == NULL ||
        *seq >= MAX_JSON_INTEGER || uptime_ms > MAX_JSON_INTEGER) return -1;
#if SPROUTSYNC_POT_TILT_ENABLED
    if (pot_monitor_started) {
        SproutSyncPotSnapshot snapshot;
        SproutSyncPotMonitorSnapshot(&snapshot);
        result = snapshot.result;
        sample = snapshot.sample;
    } else
#endif
    {
        result = SproutSyncMpu6050Read(&sample);
    }
    valid = result == SPROUTSYNC_MPU6050_OK;
    event = SproutSyncCoverTrackerUpdate(&cover_tracker, &cover_config,
        sample.pitch_deg, sample.roll_deg, valid);
    cover_state = SproutSyncCoverTrackerState(&cover_tracker);
    LogImuSample(result, &sample, *seq);
    if (PublishMessage(mqtt, 0, boot_id, (*seq)++, uptime_ms, valid, &sample, NULL) != 0) return -1;
    /* telemetry/state 共享本次启动的序号，发送失败后不回退，也不补发离线历史。 */
#if SPROUTSYNC_POT_TILT_ENABLED
    if (pot_monitor_started) {
        guard_sent = 0; /* Pending publishes a fresh combined cover/tilt snapshot below. */
    } else
#endif
    if (PublishMessage(mqtt, 1, boot_id, (*seq)++, uptime_ms, valid, &sample, NULL) != 0) return -1;
    if (event != SPROUTSYNC_COVER_EVENT_NONE &&
        PublishEventMessage(mqtt, boot_id, (*seq)++, uptime_ms, &sample,
            SproutSyncDetectedCoverStateName(cover_state), SproutSyncCoverEventName(event)) != 0) return -1;
    return SproutSyncNodePublishPending(mqtt, boot_id, seq, uptime_ms);
}

int SproutSyncNodePublishPending(SproutSyncMqtt *mqtt, const char *boot_id, uint64_t *seq, uint64_t uptime_ms)
{
#if SPROUTSYNC_POT_TILT_ENABLED
    SproutSyncPotSnapshot snapshot;
    const char *event_code;

    if (!pot_monitor_started) return 0;
    if (mqtt == NULL || !mqtt->connected || boot_id == NULL || seq == NULL ||
        *seq > MAX_JSON_INTEGER || uptime_ms > MAX_JSON_INTEGER) return -1;
    SproutSyncPotMonitorSnapshot(&snapshot);
    int valid = snapshot.result == SPROUTSYNC_MPU6050_OK;
    SproutSyncPotTiltState current = snapshot.state == SPROUTSYNC_POT_TILT_TIPPED ?
        SPROUTSYNC_POT_TILT_TIPPED : valid && snapshot.upright_ready ? snapshot.state : SPROUTSYNC_POT_TILT_UNKNOWN;
    if (!guard_sent || current != guard_state || valid != guard_valid || uptime_ms - guard_sent_ms >= POT_HEARTBEAT_MS) {
        const char *mode = current == SPROUTSYNC_POT_TILT_UPRIGHT ? "NORMAL" :
            current == SPROUTSYNC_POT_TILT_TIPPED ? "MAINT" : "INIT";
        if (PublishMessage(mqtt, 1, boot_id, (*seq)++, uptime_ms, valid, &snapshot.sample, mode) != 0) return -1;
        guard_sent = 1;
        guard_state = current;
        guard_valid = valid;
        guard_sent_ms = uptime_ms;
    }
    /* Never reannounce an old UPRIGHT while tipping or recovering from an IMU fault. */
    if (!valid || current == SPROUTSYNC_POT_TILT_UNKNOWN || current == announced_pot_state) return 0;
    if (*seq > MAX_JSON_INTEGER) return -1;

    event_code = snapshot.state == SPROUTSYNC_POT_TILT_TIPPED ? "POT_TIPPED" : "POT_UPRIGHT";
    if (PublishEventMessage(mqtt, boot_id, (*seq)++, uptime_ms, &snapshot.confirmed_pose, NULL, event_code) != 0) {
        return -1;
    }
    announced_pot_state = snapshot.state;
#else
    (void)mqtt;
    (void)boot_id;
    (void)seq;
    (void)uptime_ms;
#endif
    return 0;
}

int SproutSyncNodeSubscribeInputs(SproutSyncMqtt *mqtt)
{
    return mqtt == NULL ? -1 : 0; /* C 当前只发布，没有输入订阅。 */
}

void SproutSyncNodeMqttDisconnected(void)
{
#if SPROUTSYNC_POT_TILT_ENABLED
    /* Announce the currently confirmed posture when MQTT returns. */
    announced_pot_state = SPROUTSYNC_POT_TILT_UNKNOWN;
    guard_sent = 0;
#endif
}
#endif
