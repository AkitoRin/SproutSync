/**
 * @file sproutsync_inputs.c
 * @brief B 的有界消息队列及只观察工作任务。
 *
 * 解析在工作任务执行，状态仅由该任务访问。调度锁只保护短小的代次读取、
 * 非阻塞入队和状态提交，不包围 JSON 分配、日志或等待。不操作 GPIO/NV。
 */
#include <stdio.h>
#include <string.h>
#include "cmsis_os2.h"
#include "sproutsync_inputs.h"
#include "sproutsync_input_state.h"

#define INPUT_QUEUE_DEPTH 4U
typedef struct {
    char topic[SPROUTSYNC_INPUT_TOPIC_MAX + 1U];
    char payload[SPROUTSYNC_INPUT_PAYLOAD_MAX + 1U];
    size_t payload_length;
    uint32_t received_tick;
    uint32_t generation;
    int retained;
} InputFrame;

static osMessageQueueId_t input_queue;
static uint32_t input_generation;
static SproutSyncInputState input_state;
/** 调度锁异常后停止接纳本次启动的新观察；不尝试无锁继续。 */
static volatile int input_fault;
static uint32_t applied_generation;

/** 仅由工作任务在调度锁内调用，使失效先于任何新一帧的状态提交。 */
static void ReconcileGeneration(void)
{
    if (applied_generation != input_generation) {
        SproutSyncInputStateInvalidate(&input_state);
        applied_generation = input_generation;
    }
}

void SproutSyncInputsInvalidate(void)
{
    int32_t previous = osKernelLock();
    if (previous < 0) { input_fault = 1; return; }
    ++input_generation;
    (void)osKernelRestoreLock(previous);
}

int SproutSyncInputsEnqueue(const char *topic, size_t topic_length, const char *payload,
    size_t payload_length, int qos, int retained, int duplicate)
{
    InputFrame frame;
    osStatus_t result;
    int32_t previous;
    (void)duplicate; /* 重复与否按会话/序号判断，不能只相信 MQTT dup 标志。 */
    if (input_fault || input_queue == NULL || topic == NULL || payload == NULL || topic_length == 0U ||
        topic_length > SPROUTSYNC_INPUT_TOPIC_MAX || payload_length == 0U ||
        payload_length > SPROUTSYNC_INPUT_PAYLOAD_MAX || (qos != 0 && qos != 1) ||
        memchr(topic, '\0', topic_length) != NULL) {
        SproutSyncInputsInvalidate();
        return -1;
    }
    (void)memcpy(frame.topic, topic, topic_length);
    frame.topic[topic_length] = '\0';
    if (strcmp(frame.topic, "sproutsync/v1/telemetry/A") != 0 &&
        strcmp(frame.topic, SPROUTSYNC_INPUT_C_TELEMETRY_TOPIC) != 0 &&
        strcmp(frame.topic, "sproutsync/v1/state/C") != 0 &&
        strcmp(frame.topic, "sproutsync/v1/event/C") != 0) return -1;
    (void)memcpy(frame.payload, payload, payload_length);
    frame.payload[payload_length] = '\0';
    frame.payload_length = payload_length;
    frame.received_tick = osKernelGetTickCount();
    frame.retained = retained;
    previous = osKernelLock();
    if (previous < 0) { input_fault = 1; return -1; }
    frame.generation = input_generation;
    result = osMessageQueuePut(input_queue, &frame, 0U, 0U);
    if (result != osOK) ++input_generation;
    (void)osKernelRestoreLock(previous);
    return result == osOK ? 0 : -1;
}

static uint64_t Fingerprint(const InputFrame *frame)
{
    uint64_t hash = 14695981039346656037ULL;
    const char *strings[] = {frame->topic, frame->payload};
    size_t lengths[] = {strlen(frame->topic), frame->payload_length};
    for (unsigned int i = 0; i < 2U; ++i) {
        for (size_t j = 0; j < lengths[i]; ++j) {
            hash ^= (unsigned char)strings[i][j];
            hash *= 1099511628211ULL;
        }
        hash ^= 0xffU;
    }
    return hash;
}

/** 保持摘要短于 SDK 单条 printf 的常用上限，不打印任意原始字符串。 */
static void PrintObservation(const char *topic, const SproutSyncInputMessage *message,
    SproutSyncInputOutcome outcome, const SproutSyncInputObservation *value, uint32_t generation)
{
    const char *outcomes[] = {"accepted", "duplicate", "old", "retained", "expired", "candidate", "collision"};
    const char node = message->kind == SPROUTSYNC_INPUT_A_TELEMETRY ? 'A' : 'C';
    const int is_angle = message->kind == SPROUTSYNC_INPUT_C_TELEMETRY;
    const int observed = is_angle ? outcome == SPROUTSYNC_INPUT_ACCEPTED &&
        (message->pitch_valid || message->roll_valid) : value->field_observed;
    printf("[SproutSync][INPUT] topic=%s epoch=%lu\r\n", topic, (unsigned long)generation);
    printf("[SproutSync][INPUT] source=%s node=%c result=%s seq=%llu observed=%d conflict=%d epoch=%lu\r\n",
        message->source == SPROUTSYNC_INPUT_REAL ? "REAL" : "SIM", node,
        outcomes[(unsigned int)outcome], (unsigned long long)message->seq, observed,
        value->session_conflict, (unsigned long)generation);
    if (is_angle) {
        if (outcome != SPROUTSYNC_INPUT_ACCEPTED) return;
        char pitch[24] = "null";
        char roll[24] = "null";
        if (message->pitch_valid) (void)snprintf(pitch, sizeof(pitch), "%.6g", message->pitch_deg);
        if (message->roll_valid) (void)snprintf(roll, sizeof(roll), "%.6g", message->roll_deg);
        printf("[SproutSync][INPUT] pitchDeg=%s rollDeg=%s controlAllowed=0\r\n", pitch, roll);
    } else if (node == 'A' && value->field_observed) {
        printf("[SproutSync][INPUT] lux=%.2f controlAllowed=0\r\n", value->lux);
    } else if (node == 'C') {
        const char *cover = value->cover_state == SPROUTSYNC_COVER_OPEN ? "OPEN" :
            value->cover_state == SPROUTSYNC_COVER_CLOSED ? "CLOSED" : "UNKNOWN";
        printf("[SproutSync][INPUT] cover=%s observed=%d controlAllowed=0\r\n", cover, value->field_observed);
    }
}

/** 解析前后都核对代次；断线或队列丢帧不能让旧缓冲重新标为 fresh。 */
static void ProcessFrame(const InputFrame *frame)
{
    SproutSyncInputMessage message;
    SproutSyncInputOutcome outcome;
    SproutSyncInputObservation snapshot;
    uint32_t generation;
    int32_t previous = osKernelLock();
    if (previous < 0 || input_fault) {
        input_fault = 1;
        if (previous >= 0) (void)osKernelRestoreLock(previous);
        return;
    }
    ReconcileGeneration();
    generation = input_generation;
    (void)osKernelRestoreLock(previous);
    if (frame->generation != generation) return;
    if (SproutSyncInputParse(frame->topic, frame->payload, frame->payload_length, &message) != 0) {
        printf("[SproutSync][INPUT] rejected format/schema/identity\r\n");
        return;
    }
    uint64_t fingerprint = Fingerprint(frame);
    previous = osKernelLock();
    if (previous < 0) { input_fault = 1; return; }
    ReconcileGeneration();
    if (frame->generation != input_generation) {
        (void)osKernelRestoreLock(previous);
        return;
    }
    outcome = SproutSyncInputStateApply(&input_state, &message, fingerprint, frame->retained,
        frame->received_tick, osKernelGetTickCount(), osKernelGetTickFreq());
    snapshot = input_state.nodes[(unsigned int)message.source][SproutSyncInputSlotForKind(message.kind)];
    (void)osKernelRestoreLock(previous);
    /* 记录的是此代次提交时的快照，不把日志当作此刻在线或安全查询接口。 */
    PrintObservation(frame->topic, &message, outcome, &snapshot, frame->generation);
}

static void InputTask(void *argument)
{
    InputFrame frame;
    (void)argument;
    for (;;) {
        uint32_t wait_ticks = osKernelGetTickFreq() / 10U;
        osStatus_t result = osMessageQueueGet(input_queue, &frame, NULL, wait_ticks == 0U ? 1U : wait_ticks);
        int32_t previous = osKernelLock();
        if (previous < 0) { input_fault = 1; SproutSyncInputStateInvalidate(&input_state); continue; }
        ReconcileGeneration();
        SproutSyncInputStateExpire(&input_state, osKernelGetTickCount(), osKernelGetTickFreq());
        (void)osKernelRestoreLock(previous);
        if (input_fault) SproutSyncInputStateInvalidate(&input_state);
        else if (result == osOK) ProcessFrame(&frame);
    }
}

int SproutSyncInputsStart(void)
{
    osThreadAttr_t attributes = {0};
    if (input_queue != NULL) return 0;
    SproutSyncInputStateInit(&input_state);
    input_queue = osMessageQueueNew(INPUT_QUEUE_DEPTH, sizeof(InputFrame), NULL);
    if (input_queue == NULL) return -1;
    attributes.name = "SproutSyncInputs";
    attributes.stack_size = 8192;
    attributes.priority = osPriorityNormal;
    if (osThreadNew(InputTask, NULL, &attributes) == NULL) {
        (void)osMessageQueueDelete(input_queue);
        input_queue = NULL;
        return -1;
    }
    return 0;
}
