#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <sys/time.h>

static int HostGetTimeOfDay(struct timeval *value, void *zone);
#define gettimeofday HostGetTimeOfDay
#include "../../applications/SproutSync/nodes/B/sproutsync_inputs.c"
#undef gettimeofday
#include "../../applications/SproutSync/nodes/B/sproutsync_b_runtime.c"

static InputFrame frame_queue[INPUT_QUEUE_DEPTH];
static unsigned int frame_count, threads, state_count, ack_count, telemetry_count;
static uint32_t now_tick;
static int scheduler_locked, gpio_ready, pump_on, light_on, fail_ack;

static int HostGetTimeOfDay(struct timeval *value, void *zone)
{ (void)zone; value->tv_sec = 0; value->tv_usec = 0; return 0; }

uint32_t osKernelGetTickCount(void) { return now_tick; }
uint32_t osKernelGetTickFreq(void) { return 1000U; }
int osDelay(uint32_t delay) { (void)delay; assert(!"unexpected blocking delay"); return -1; }
int32_t osKernelLock(void)
{ int previous = scheduler_locked; scheduler_locked = 1; return previous; }
int32_t osKernelRestoreLock(int32_t previous)
{ scheduler_locked = previous; return previous; }

osMessageQueueId_t osMessageQueueNew(uint32_t size, uint32_t item_size, const void *attributes)
{
    (void)attributes;
    assert(gpio_ready && size == INPUT_QUEUE_DEPTH && item_size == sizeof(InputFrame));
    return frame_queue;
}
osStatus_t osMessageQueueDelete(osMessageQueueId_t queue)
{ assert(queue == frame_queue); frame_count = 0U; return osOK; }
osStatus_t osMessageQueuePut(osMessageQueueId_t queue, const void *item, uint8_t priority, uint32_t timeout)
{
    assert(queue == frame_queue && scheduler_locked && priority == 0U && timeout == 0U);
    if (frame_count == INPUT_QUEUE_DEPTH) return -1;
    frame_queue[frame_count++] = *(const InputFrame *)item;
    return osOK;
}
osStatus_t osMessageQueueGet(osMessageQueueId_t queue, void *item, uint8_t *priority, uint32_t timeout)
{
    (void)priority;
    assert(queue == frame_queue && timeout == 0U);
    if (frame_count == 0U) return -1;
    *(InputFrame *)item = frame_queue[0];
    (void)memmove(frame_queue, frame_queue + 1U, (--frame_count) * sizeof(InputFrame));
    return osOK;
}
void *osThreadNew(osThreadFunc_t function, void *argument, const osThreadAttr_t *attributes)
{
    assert(argument == NULL && gpio_ready);
    if (threads == 0U) assert(function == InputTask && attributes->priority == osPriorityNormal);
    else if (threads == 1U) assert(function == SproutSyncControlTask && attributes->priority > osPriorityNormal);
    else assert(threads == 2U && function == LightSampleTask && attributes->priority < osPriorityNormal);
    ++threads;
    return frame_queue;
}

int SproutSyncActuatorsInit(void) { gpio_ready = 1; return 0; }
int SproutSyncActuatorsWrite(SproutSyncRelay relay, int on)
{
    assert(gpio_ready && !scheduler_locked);
    if (relay == SPROUTSYNC_RELAY_PUMP) pump_on = on;
    else light_on = on;
    assert(!(pump_on && light_on));
    return 0;
}
int SproutSyncBh1750Init(void) { assert(!"sensor access in network task"); return -1; }
int SproutSyncBh1750Read(float *lux) { (void)lux; assert(!"sensor access in network task"); return -1; }

int SproutSyncMqttPublishTelemetry(SproutSyncMqtt *mqtt, const char *boot_id,
    uint64_t seq, uint64_t uptime_ms, int valid, float lux)
{
    (void)boot_id; (void)seq; (void)uptime_ms;
    assert(mqtt->connected && !scheduler_locked);
    assert(valid && lux == 3200.0f);
    ++telemetry_count;
    return 0;
}
int SproutSyncMqttPublishPayload(SproutSyncMqtt *mqtt, const char *topic, enum QoS qos, const char *json)
{
    assert(mqtt->connected && qos == QOS1 && !scheduler_locked);
    printf("%s\t%s\n", topic, json);
    if (strcmp(topic, SPROUTSYNC_B_STATE_TOPIC) == 0) ++state_count;
    else {
        assert(strcmp(topic, SPROUTSYNC_ACK_TOPIC) == 0);
        ++ack_count;
        if (fail_ack) return -1;
    }
    return 0;
}

static void Receive(const char *topic, const char *json, int retained)
{
    InputFrame frame;
    assert(SproutSyncInputsEnqueue(topic, strlen(topic), json, strlen(json), QOS1, retained, 0) == 0);
    assert(osMessageQueueGet(input_queue, &frame, NULL, 0U) == osOK);
    ProcessFrame(&frame);
}

static void Guard(unsigned int seq, int retained, const char *source, const char *mode,
    const char *quality, const char *fault)
{
    char json[512];
    int length = snprintf(json, sizeof(json),
        "{\"schemaVersion\":1,\"kind\":\"state\",\"senderId\":\"C\",\"bootId\":\"pot-c\","
        "\"seq\":%u,\"uptimeMs\":%u,\"source\":\"%s\",\"quality\":{\"imu\":\"ok\",\"potTilt\":\"%s\"},"
        "\"data\":{\"coverState\":\"UNKNOWN\",\"safetyMode\":\"%s\",\"faultCode\":\"%s\"}}",
        seq, seq * 100U, source, quality, mode, fault);
    assert(length > 0 && (size_t)length < sizeof(json));
    Receive("sproutsync/v1/state/C", json, retained);
    ControlTick();
}

static void SendCommand(const char *id, const char *data, int retained)
{
    char json[512];
    int length = snprintf(json, sizeof(json),
        "{\"schemaVersion\":1,\"kind\":\"command\",\"senderId\":\"SERVER\",\"targetNodeId\":\"B\","
        "\"requestId\":\"%s\",\"issuedAtMs\":0,\"ttlMs\":10000,\"data\":%s}", id, data);
    assert(length > 0 && (size_t)length < sizeof(json));
    Receive(SPROUTSYNC_COMMAND_TOPIC, json, retained);
}

int main(void)
{
    const char *boot_id = "boot-b-runtime-host";
    const char *event_topic = "sproutsync/v1/event/C";
    const char *telemetry_topic = "sproutsync/v1/telemetry/A";
    uint64_t seq = 0U;
    SproutSyncMqtt mqtt = {0};
    SproutSyncControlInputs inputs = {0};
    SproutSyncAck ack;
    mqtt.connected = 1;
    assert(SproutSyncNodeStart() == 0 && SproutSyncNodeHardwareInit() == 0 && threads == 3U);
    LightSample sample = {1, 3200.0f, 1, 3200.0f, 0U};
    light_sample = sample;
    Receive(telemetry_topic, "{\"schemaVersion\":1,\"kind\":\"telemetry\",\"senderId\":\"A\","
        "\"bootId\":\"sim-a\",\"seq\":1,\"uptimeMs\":1,\"source\":\"SIM\","
        "\"quality\":{\"lux\":\"ok\",\"soil\":\"ok\"},\"data\":{\"lux\":5,\"soilMoisturePct\":5}}", 0);
    SproutSyncInputsReadControl(&inputs);
    assert(!inputs.lux_valid && !inputs.soil_valid);
    assert(SproutSyncNodePublishCycle(&mqtt, boot_id, &seq, now_tick) == 0 && state_count == 1);
    ControlTick();
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_INIT); /* still waiting for C */
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) == 0 && state_count == 1);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) == 0 && state_count == 1);
    assert(SproutSyncNodePublishCycle(&mqtt, boot_id, &seq, now_tick) == 0 && state_count == 2 && telemetry_count == 2);

    SendCommand("runtime-retained", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}", 1);
    ControlTick();
    assert(!pump_on);
    fail_ack = 1;
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) != 0);
    assert(SproutSyncControlPeekAck(&controller, &ack) && strcmp(ack.reason, "REJECTED_RETAINED") == 0);
    fail_ack = 0;
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) == 0 && ack_count == 2);
    assert(!SproutSyncControlPeekAck(&controller, &ack));

    Guard(0, 0, "SIM", "NORMAL", "ok", "NONE");
    Guard(0, 1, "REAL", "NORMAL", "ok", "NONE");
    SendCommand("not-ready", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}", 0);
    ControlTick();
    assert(!pump_on && state_snapshot.safety == SPROUTSYNC_SAFETY_INIT);
    assert(SproutSyncControlPeekAck(&controller, &ack) && strcmp(ack.reason, "REJECTED_POT_UNCONFIRMED") == 0);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) == 0);
    Guard(0, 0, "REAL", "NORMAL", "ok", "NONE");
    SendCommand("runtime-water", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}", 0);
    ControlTick();
    assert(pump_on && !light_on);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) == 0);
    now_tick = 200U;
    Receive(event_topic, "{\"schemaVersion\":1,\"kind\":\"event\",\"senderId\":\"C\",\"bootId\":\"pot-c\","
        "\"seq\":1,\"uptimeMs\":200,\"source\":\"REAL\",\"data\":{\"eventCode\":\"POT_TIPPED\"}}", 0);
    now_tick += 20U;
    ControlTick();
    assert(!pump_on && strcmp(state_snapshot.fault, "POT_TIPPED") == 0);
    assert(SproutSyncControlPeekAck(&controller, &ack) && strcmp(ack.reason, "ABORTED_SAFETY") == 0 &&
        ack.actual_duration_ms == 220U);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) == 0);
    Receive(event_topic, "{\"schemaVersion\":1,\"kind\":\"event\",\"senderId\":\"C\",\"bootId\":\"pot-c\","
        "\"seq\":2,\"uptimeMs\":220,\"source\":\"REAL\",\"data\":{\"eventCode\":\"POT_UPRIGHT\"}}", 0);
    ControlTick();
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_MAINT && !pump_on);
    Guard(3, 0, "REAL", "NORMAL", "ok", "NONE");
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_NORMAL && !pump_on);

    SendCommand("earlier-clear", "{\"action\":\"UPDATE_CONFIG\",\"config\":{\"clearStop\":true}}", 0);
    SendCommand("priority-stop", "{\"action\":\"STOP_ALL\"}", 0);
    ControlTick();
    assert(controller.manual_stop && strcmp(state_snapshot.fault, "MANUAL_STOP") == 0);
    ControlTick();
    assert(controller.manual_stop);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) == 0);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) == 0);
    SendCommand("new-clear", "{\"action\":\"UPDATE_CONFIG\",\"config\":{\"clearStop\":true}}", 0);
    ControlTick();
    assert(!controller.manual_stop);
    assert(SproutSyncNodePublishPending(&mqtt, boot_id, &seq, now_tick) == 0);
    SendCommand("prior-light", "{\"action\":\"SET_LIGHT\",\"lightOn\":true}", 0);
    now_tick += 120U;
    ControlTick();
    assert(light_on);
    Guard(4, 0, "REAL", "INIT", "ok", "NONE");
    assert(light_on && state_snapshot.safety == SPROUTSYNC_SAFETY_INIT);
    Guard(5, 0, "REAL", "MAINT", "ok", "POT_TIPPED");
    assert(!light_on && state_snapshot.safety == SPROUTSYNC_SAFETY_MAINT);
    Guard(3, 0, "REAL", "NORMAL", "ok", "NONE");
    Guard(6, 0, "REAL", "NORMAL", "invalid", "NONE");
    assert(!light_on && state_snapshot.safety == SPROUTSYNC_SAFETY_MAINT);
    Guard(7, 0, "REAL", "NORMAL", "ok", "NONE");
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_NORMAL && !light_on);
    now_tick += 1799U;
    Guard(7, 0, "REAL", "NORMAL", "ok", "NONE");
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_NORMAL);
    ++now_tick;
    ControlTick();
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_INIT);
    Guard(8, 0, "REAL", "NORMAL", "ok", "NONE");
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_NORMAL);
    SproutSyncInputsInvalidate();
    ControlTick();
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_INIT);
    Guard(8, 0, "REAL", "NORMAL", "ok", "NONE");
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_INIT);
    Guard(9, 0, "REAL", "NORMAL", "ok", "NONE");
    assert(state_snapshot.safety == SPROUTSYNC_SAFETY_NORMAL);
    puts("PASS B runtime: GPIO first, control priority, SIM isolation, QoS1 retry, state heartbeat, STOP priority");
    return 0;
}
