/** B task ownership and thread-safe snapshots for the MQTT main loop. */
#include "sproutsync_private_config.h"

#if defined(SPROUTSYNC_NODE_PROFILE_B)
#include <stdio.h>
#include "sproutsync_inputs.h"
#include "sproutsync_node_hooks.h"
#include <float.h>
#include <string.h>
#include "cJSON.h"
#include "cmsis_os2.h"
#include "sproutsync_actuators.h"
#include "sproutsync_bh1750.h"
#include "sproutsync_control.h"

static SproutSyncControl controller;
static SproutSyncControlState state_snapshot;
static uint32_t state_revision;
static int state_dirty;

typedef struct {
    int valid;
    float lux;
    int has_feedback;
    float feedback_lux;
    uint32_t feedback_tick;
} LightSample;

static LightSample light_sample;

static void CommitState(void)
{
    const SproutSyncControlState *state = &controller.state;
    int32_t previous = osKernelLock();
    if (previous < 0) return;
    if (state->safety != state_snapshot.safety || state->pump != state_snapshot.pump ||
        state->cover_state != state_snapshot.cover_state || state->cover_fresh != state_snapshot.cover_fresh ||
        state->light_on != state_snapshot.light_on || strcmp(state->fault, state_snapshot.fault) != 0) {
        state_snapshot = *state;
        ++state_revision;
        state_dirty = 1;
    }
    (void)osKernelRestoreLock(previous);
}

static void ControlTick(void)
{
    SproutSyncControlInputs inputs = {0};
    SproutSyncCommand command;
    const SproutSyncCommand *pending = NULL;
    uint32_t tick;
    int32_t previous;

    SproutSyncInputsReadControl(&inputs);
    previous = osKernelLock();
    if (previous >= 0) {
        tick = osKernelGetTickCount();
        inputs.feedback_valid = light_sample.has_feedback &&
            (uint64_t)(uint32_t)(tick - light_sample.feedback_tick) * 1000ULL <=
                30000ULL * controller.frequency;
        inputs.feedback_lux = light_sample.feedback_lux;
        if (!inputs.feedback_valid) light_sample.has_feedback = 0;
        (void)osKernelRestoreLock(previous);
    } else {
        inputs.input_fault = 1;
    }
    if (SproutSyncInputsTakeCommand(&command, SproutSyncControlCanTakeCommand(&controller, 1),
            SproutSyncControlCanTakeCommand(&controller, 0))) pending = &command;
    tick = osKernelGetTickCount();
    if (SproutSyncControlStep(&controller, &inputs, pending, tick)) SproutSyncInputsAcceptNewSessions();
    CommitState();
}

static void SproutSyncControlTask(void *argument)
{
    (void)argument;
    for (;;) {
        ControlTick();
        uint32_t delay = SproutSyncControlDelay(&controller, osKernelGetTickCount());
        if (delay != 0U) (void)osDelay(delay);
    }
}

static void LightSampleTask(void *argument)
{
    int ready = 0;
    uint32_t period = osKernelGetTickFreq() * 10U;
    (void)argument;
    for (;;) {
        uint32_t start = osKernelGetTickCount();
        float lux = 0.0f;
        int32_t previous;
        int valid;

        if (!ready) ready = SproutSyncBh1750Init() == 0;
        valid = ready && SproutSyncBh1750Read(&lux) == 0 && lux >= 0.0f && lux <= FLT_MAX;
        if (!valid) ready = 0;
        previous = osKernelLock();
        if (previous >= 0) {
            light_sample.valid = valid;
            light_sample.lux = lux;
            if (valid) {
                light_sample.has_feedback = 1;
                light_sample.feedback_lux = lux;
                light_sample.feedback_tick = osKernelGetTickCount();
            }
            (void)osKernelRestoreLock(previous);
        }
        uint32_t elapsed = osKernelGetTickCount() - start;
        (void)osDelay(elapsed < period ? period - elapsed : 1U);
    }
}

int SproutSyncNodeHardwareInit(void)
{
    osThreadAttr_t attributes = {0};
    attributes.name = "SproutSyncLux";
    attributes.stack_size = 4096;
    attributes.priority = osPriorityBelowNormal;
    if (osThreadNew(LightSampleTask, NULL, &attributes) == NULL) {
        printf("[SproutSync][B] feedbackLux task unavailable\r\n");
    }
    return 0;
}

static int PublishState(SproutSyncMqtt *mqtt, const char *boot_id, uint64_t *seq,
    uint64_t uptime_ms, int periodic)
{
    SproutSyncControlState state;
    uint32_t revision;
    int rc;
    int32_t previous = osKernelLock();
    if (previous < 0) return -1;
    if (!periodic && !state_dirty) {
        (void)osKernelRestoreLock(previous);
        return 0;
    }
    state = state_snapshot;
    revision = state_revision;
    (void)osKernelRestoreLock(previous);

    char *json = SproutSyncEncodeBState(&state, boot_id, (*seq)++, uptime_ms);
    if (json == NULL) return -1;
    rc = SproutSyncMqttPublishPayload(mqtt, SPROUTSYNC_B_STATE_TOPIC, QOS1, json);
    cJSON_free(json);
    if (rc == 0) {
        previous = osKernelLock();
        if (previous < 0) return -1;
        if (revision == state_revision) state_dirty = 0;
        (void)osKernelRestoreLock(previous);
    }
    return rc;
}

int SproutSyncNodePublishPending(SproutSyncMqtt *mqtt, const char *boot_id, uint64_t *seq, uint64_t uptime_ms)
{
    SproutSyncAck ack;
    int available;
    int rc = PublishState(mqtt, boot_id, seq, uptime_ms, 0);
    int32_t previous;
    if (rc != 0) return rc;

    /* A single reader peeks until PUBACK. The high-priority producer appends without yielding. */
    previous = osKernelLock();
    if (previous < 0) return -1;
    available = SproutSyncControlPeekAck(&controller, &ack);
    (void)osKernelRestoreLock(previous);
    if (!available) return 0;

    char *json = SproutSyncEncodeAck(&ack, boot_id, (*seq)++, uptime_ms);
    if (json == NULL) return -1;
    rc = SproutSyncMqttPublishPayload(mqtt, SPROUTSYNC_ACK_TOPIC, QOS1, json);
    cJSON_free(json);
    if (rc == 0) {
        previous = osKernelLock();
        if (previous < 0) return -1;
        SproutSyncControlPopAck(&controller);
        (void)osKernelRestoreLock(previous);
    }
    return rc;
}

int SproutSyncNodePublishCycle(SproutSyncMqtt *mqtt, const char *boot_id,
    uint64_t *seq, uint64_t uptime_ms)
{
    LightSample sample;
    int rc = PublishState(mqtt, boot_id, seq, uptime_ms, 1);
    int32_t previous;
    if (rc != 0) return rc;
    previous = osKernelLock();
    if (previous < 0) return -1;
    sample = light_sample;
    (void)osKernelRestoreLock(previous);
    return SproutSyncMqttPublishTelemetry(mqtt, boot_id, (*seq)++, uptime_ms,
        sample.valid && sample.has_feedback, sample.lux);
}

int SproutSyncNodeStart(void)
{
    osThreadAttr_t attributes = {0};
    const char *fault = SproutSyncActuatorsInit() == 0 ? NULL : "GPIO_INIT_FAILED";
    uint32_t frequency = osKernelGetTickFreq();
    if (SproutSyncInputsStart() != 0 && fault == NULL) fault = "INPUT_INIT_FAILED";
    SproutSyncControlInit(&controller, osKernelGetTickCount(), frequency, SproutSyncActuatorsWrite, fault);
    state_snapshot = controller.state;
    state_dirty = 1;
    attributes.name = "SproutSyncControl";
    attributes.stack_size = 4096;
    attributes.priority = osPriorityAboveNormal;
    if (osThreadNew(SproutSyncControlTask, NULL, &attributes) == NULL) {
        SproutSyncControlInit(&controller, osKernelGetTickCount(), frequency, SproutSyncActuatorsWrite,
            fault == NULL ? "CONTROL_TASK_FAILED" : fault);
        state_snapshot = controller.state;
    }
    return 0;
}

#endif
