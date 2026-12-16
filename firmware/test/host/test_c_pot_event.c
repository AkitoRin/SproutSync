/** @file test_c_pot_event.c @brief C 倾倒事件的待发送、重试和重连验证。 */
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "cJSON.h"
#include "sproutsync_mqtt.h"
#include "sproutsync_pot_monitor.h"

static SproutSyncPotSnapshot monitor;
static int monitor_starts;
static int attempts;
static int sent;
static int states;
static int fail_next_publish;
static int emit_messages;
static double last_sent_seq = -1.0;

int SproutSyncPotMonitorStart(void)
{
    ++monitor_starts;
    return 0;
}

void SproutSyncPotMonitorSnapshot(SproutSyncPotSnapshot *snapshot)
{
    assert(snapshot != NULL);
    *snapshot = monitor;
}

int SproutSyncMpu6050Init(void)
{
    assert(0 && "The pot monitor owns the IMU");
    return -1;
}

SproutSyncMpu6050Result SproutSyncMpu6050Read(SproutSyncMpu6050Sample *sample)
{
    (void)sample;
    assert(0 && "The pot monitor owns the IMU");
    return SPROUTSYNC_MPU6050_INIT_ERROR;
}

static void ExpectString(const cJSON *object, const char *field, const char *expected)
{
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(object, field);
    assert(cJSON_IsString(value) && strcmp(value->valuestring, expected) == 0);
}

static void ExpectAngle(const cJSON *data, const char *field, double expected)
{
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(data, field);
    assert(cJSON_IsNumber(value) && fabs(value->valuedouble - expected) < 0.0001);
}

int SproutSyncMqttPublishPayload(SproutSyncMqtt *mqtt, const char *topic, enum QoS qos, const char *payload)
{
    cJSON *root = cJSON_Parse(payload);
    const cJSON *data = cJSON_GetObjectItemCaseSensitive(root, "data");
    const cJSON *quality = cJSON_GetObjectItemCaseSensitive(root, "quality");
    const cJSON *seq = cJSON_GetObjectItemCaseSensitive(root, "seq");
    assert(mqtt != NULL && mqtt->connected && cJSON_IsObject(root));
    assert(qos == QOS1);
    assert(cJSON_IsObject(data) && cJSON_IsObject(quality));
    assert(cJSON_IsNumber(seq) && seq->valuedouble > last_sent_seq);
    ExpectString(root, "senderId", "C");
    ExpectString(root, "source", "REAL");
    if (strcmp(topic, "sproutsync/v1/state/C") == 0) {
        int valid = monitor.result == SPROUTSYNC_MPU6050_OK;
        int tipped = monitor.state == SPROUTSYNC_POT_TILT_TIPPED;
        ExpectString(root, "kind", "state");
        ExpectString(quality, "imu", valid ? "ok" : "invalid");
        ExpectString(quality, "potTilt", valid ? "ok" : "invalid");
        ExpectString(data, "safetyMode", tipped ? "MAINT" : valid && monitor.upright_ready ? "NORMAL" : "INIT");
        ExpectString(data, "faultCode", tipped ? "POT_TIPPED" : "NONE");
        ++states;
        last_sent_seq = seq->valuedouble;
        if (emit_messages) printf("JSON %s %s\n", topic, payload);
        cJSON_Delete(root);
        return 0;
    }
    assert(strcmp(topic, "sproutsync/v1/event/C") == 0);
    ExpectString(root, "kind", "event");
    ExpectString(quality, "imu", "ok");
    ExpectString(data, "eventCode", monitor.state == SPROUTSYNC_POT_TILT_TIPPED ? "POT_TIPPED" : "POT_UPRIGHT");
    assert(cJSON_GetObjectItemCaseSensitive(data, "coverState") == NULL);
    ExpectAngle(data, "pitchDeg", monitor.confirmed_pose.pitch_deg);
    ExpectAngle(data, "rollDeg", monitor.confirmed_pose.roll_deg);
    ++attempts;
    if (fail_next_publish) {
        fail_next_publish = 0;
        cJSON_Delete(root);
        return -1;
    }
    ++sent;
    last_sent_seq = seq->valuedouble;
    if (emit_messages) printf("JSON %s %s\n", topic, payload);
    cJSON_Delete(root);
    return 0;
}

#include "../../applications/SproutSync/nodes/C/sproutsync_node.c"

int main(int argc, char **argv)
{
    SproutSyncMqtt mqtt = {.connected = 1};
    uint64_t seq = 0;
    const char *boot_id = "boot-c-pot-test";
    emit_messages = argc == 2 && strcmp(argv[1], "--emit") == 0;
    assert(SproutSyncNodeStart() == 0);
    assert(SproutSyncNodeHardwareInit() == 0);
    assert(monitor_starts == 1);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 1000U) == 0);
    assert(attempts == 0 && states == 1);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 1999U) == 0 && states == 1);

    monitor.state = SPROUTSYNC_POT_TILT_TIPPED;
    monitor.confirmed_pose.pitch_deg = -20.64f;
    monitor.confirmed_pose.roll_deg = 47.55f;
    monitor.sample.pitch_deg = -21.0f;
    monitor.sample.roll_deg = 45.0f;
    monitor.result = SPROUTSYNC_MPU6050_I2C_ERROR;
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 2000U) == 0);
    assert(attempts == 0);

    monitor.result = SPROUTSYNC_MPU6050_OK;
    fail_next_publish = 1;
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 3000U) == -1);
    assert(attempts == 1 && sent == 0);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 4000U) == 0);
    assert(attempts == 2 && sent == 1);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 5000U) == 0);
    assert(attempts == 2 && sent == 1);

    monitor.state = SPROUTSYNC_POT_TILT_UPRIGHT;
    monitor.upright_ready = 1;
    monitor.confirmed_pose.pitch_deg = 0.61f;
    monitor.confirmed_pose.roll_deg = 100.12f;
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 6000U) == 0);
    assert(attempts == 3 && sent == 2);
    SproutSyncNodeMqttDisconnected();
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 7000U) == 0);
    assert(attempts == 4 && sent == 3);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 8000U) == 0);
    assert(attempts == 4 && sent == 3);
    assert(states == 8);
    monitor.upright_ready = 0;
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 8200U) == 0 && states == 9);
    SproutSyncNodeMqttDisconnected();
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 8300U) == 0 && states == 10);
    assert(sent == 3); /* Never send the previous UPRIGHT when tilted. */
    monitor.upright_ready = 1;
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 9300U) == 0 && states == 11 && sent == 4);
    monitor.upright_ready = 0;
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 9500U) == 0 && states == 12);
    monitor.upright_ready = 1;
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, 10400U) == 0 && states == 13 && sent == 4);

    puts("PASS C pot event: fresh snapshot, retry, dedupe, recovery and reconnect");
    return 0;
}
