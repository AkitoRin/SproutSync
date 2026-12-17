/**
 * @file sproutsync_inputs.c
 * @brief B 的有界消息队列及只观察工作任务。
 *
 * 解析在工作任务执行。调度锁保护代次、入队和观察快照。
 * GPIO、JSON 分配、日志和阻塞等待均在锁外执行。
 */
#include <stdio.h>
#include <string.h>
#include "cmsis_os2.h"
#include "sproutsync_inputs.h"
#include "sproutsync_input_state.h"

#if defined(SPROUTSYNC_NODE_PROFILE_B)
#include <sys/time.h>
#define COMMAND_INBOX_DEPTH 6U
static SproutSyncCommand commands[COMMAND_INBOX_DEPTH];
static unsigned int command_count;
static uint64_t command_order;

static int IsEmergencyStop(const SproutSyncCommand *command)
{
    return !command->retained && command->validation == SPROUTSYNC_COMMAND_VALID &&
        command->action == SPROUTSYNC_STOP_ALL;
}
#endif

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

/** 在调度锁内调用，使失效先于新一帧的状态提交或控制读取。 */
static void ReconcileGeneration(void)
{
    if (applied_generation != input_generation) {
        SproutSyncInputStateInvalidate(&input_state);
#if defined(SPROUTSYNC_NODE_PROFILE_B)
        /* A validated STOP remains safe to honor after a disconnect. */
        unsigned int kept = 0;
        for (unsigned int i = 0; i < command_count; ++i) {
            if (IsEmergencyStop(&commands[i])) commands[kept++] = commands[i];
        }
        command_count = kept;
#endif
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
#if defined(SPROUTSYNC_NODE_PROFILE_B)
        strcmp(frame.topic, SPROUTSYNC_COMMAND_TOPIC) != 0 &&
#endif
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

#if defined(SPROUTSYNC_NODE_PROFILE_B)
static uint64_t UtcAtReceive(uint32_t received_tick)
{
    struct timeval utc;
    uint32_t frequency = osKernelGetTickFreq();
    uint64_t elapsed;
    uint64_t now_ms;
    /* The SDK can start with an uptime-based timeval. A set UTC clock has a real epoch. */
    if (frequency == 0U || gettimeofday(&utc, NULL) != 0 || utc.tv_sec < 1704067200L) return 0U;
    elapsed = (uint64_t)(uint32_t)(osKernelGetTickCount() - received_tick) * 1000ULL / frequency;
    now_ms = (uint64_t)utc.tv_sec * 1000ULL + (uint64_t)utc.tv_usec / 1000ULL;
    return now_ms > elapsed ? now_ms - elapsed : 0U;
}

static void ProcessCommand(const InputFrame *frame)
{
    SproutSyncCommand command;
    int32_t previous;
    if (SproutSyncCommandParse(frame->payload, frame->payload_length, &command) == SPROUTSYNC_COMMAND_UNCORRELATED) return;
    command.retained = frame->retained;
    command.received_tick = frame->received_tick;
    command.received_at_ms = UtcAtReceive(frame->received_tick);
    command.input_generation = frame->generation;
    previous = osKernelLock();
    if (previous < 0) { input_fault = 1; return; }
    ReconcileGeneration();
    if ((frame->generation == input_generation || IsEmergencyStop(&command)) &&
        command_count < COMMAND_INBOX_DEPTH - (IsEmergencyStop(&command) ? 0U : 1U)) {
        command.order = ++command_order;
        commands[command_count++] = command;
    }
    (void)osKernelRestoreLock(previous);
}

void SproutSyncInputsReadControl(SproutSyncControlInputs *inputs)
{
    int32_t previous = osKernelLock();
    if (previous < 0) {
        input_fault = inputs->input_fault = 1;
        return;
    }
    ReconcileGeneration();
    SproutSyncInputStateExpire(&input_state, osKernelGetTickCount(), osKernelGetTickFreq());
    const SproutSyncInputObservation *a = &input_state.nodes[SPROUTSYNC_INPUT_REAL][SPROUTSYNC_INPUT_A_SLOT];
    const SproutSyncInputObservation *c = &input_state.nodes[SPROUTSYNC_INPUT_REAL][SPROUTSYNC_INPUT_C_COVER_SLOT];
    inputs->input_fault = input_fault;
    inputs->input_generation = input_generation;
    inputs->lux_valid = !input_fault && a->field_observed;
    inputs->lux = a->lux;
    inputs->soil_valid = !input_fault && a->soil_observed && !a->soil_calibrating;
    inputs->soil_pct = a->soil_moisture_pct;
    inputs->soil_tick = a->soil_tick;
    inputs->soil_seq = a->soil_seq;
    inputs->cover_open = c->cover_open;
    inputs->pot_tipped = c->pot_tipped;
    inputs->pot_upright = c->pot_upright && !c->session_conflict &&
        !input_state.nodes[SPROUTSYNC_INPUT_REAL][SPROUTSYNC_INPUT_C_ANGLE_SLOT].session_conflict;
    inputs->cover_fresh = !input_fault && c->field_observed;
    inputs->cover_state = c->cover_open ? SPROUTSYNC_COVER_OPEN :
        inputs->cover_fresh ? c->cover_state : SPROUTSYNC_COVER_UNKNOWN;
    (void)osKernelRestoreLock(previous);
}

int SproutSyncInputsTakeCommand(SproutSyncCommand *command, int allow_stop, int allow_normal)
{
    unsigned int index;
    int taken = 0;
    int32_t previous = osKernelLock();
    if (previous < 0) { input_fault = 1; return 0; }
    ReconcileGeneration();
    for (index = 0; index < command_count && !IsEmergencyStop(&commands[index]); ++index) {}
    if (index == command_count && allow_normal && command_count != 0U) index = 0U;
    if (index < command_count && (IsEmergencyStop(&commands[index]) ? allow_stop : allow_normal)) {
        *command = commands[index];
        --command_count;
        (void)memmove(&commands[index], &commands[index + 1U], (command_count - index) * sizeof(*command));
        taken = 1;
    }
    (void)osKernelRestoreLock(previous);
    return taken;
}

void SproutSyncInputsAcceptNewSessions(void)
{
    int32_t previous = osKernelLock();
    if (previous < 0) { input_fault = 1; return; }
    ReconcileGeneration();
    SproutSyncInputStateAcceptSessions(&input_state, osKernelGetTickCount(), osKernelGetTickFreq());
    (void)osKernelRestoreLock(previous);
}
#endif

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
    } else if (node == 'A') {
        if (value->field_observed) {
            printf("[SproutSync][INPUT] lux=%.2f controlAllowed=0\r\n", value->lux);
        }
        if (value->soil_observed) {
            printf("[SproutSync][INPUT] soil=%.1f%% raw=%llu observed=1 controlAllowed=0\r\n",
                value->soil_moisture_pct, (unsigned long long)(value->soil_raw_valid ? value->soil_raw : 0ULL));
        } else if (value->soil_calibrating && value->soil_raw_valid) {
            printf("[SproutSync][INPUT] soil=calibrating raw=%llu observed=0 controlAllowed=0\r\n",
                (unsigned long long)value->soil_raw);
        }
    } else {
        const char *cover = value->cover_state == SPROUTSYNC_COVER_OPEN ? "OPEN" :
            value->cover_state == SPROUTSYNC_COVER_CLOSED ? "CLOSED" : "UNKNOWN";
        printf("[SproutSync][INPUT] cover=%s observed=%d potGuard=%s\r\n", cover, value->field_observed,
            value->pot_tipped ? "TIPPED" : value->pot_upright && !value->session_conflict ? "UPRIGHT" : "WAIT");
    }
}

/* Compare C's sampling clock with B's MQTT arrival and queue delay, outside the control task. */
static void LogPostureGap(const InputFrame *frame, const SproutSyncInputMessage *message)
{
    static uint32_t last_tick, last_generation;
    static uint64_t last_uptime;
    static char last_boot[SPROUTSYNC_INPUT_BOOT_MAX + 1U];
    const uint32_t hz = osKernelGetTickFreq();
    if (hz == 0U) return;
    if (frame->generation == last_generation && strcmp(last_boot, message->boot_id) == 0 &&
        message->uptime_ms >= last_uptime) {
        uint64_t gap = (uint64_t)(uint32_t)(frame->received_tick - last_tick) * 1000U / hz;
        uint64_t queued = (uint64_t)(uint32_t)(osKernelGetTickCount() - frame->received_tick) * 1000U / hz;
        if (gap + queued >= SPROUTSYNC_POT_WINDOW_MS) {
            printf("[SproutSync][POT] seq=%llu senderGapMs=%llu arrivalGapMs=%llu queueMs=%llu\r\n",
                (unsigned long long)message->seq, (unsigned long long)(message->uptime_ms - last_uptime),
                (unsigned long long)gap, (unsigned long long)queued);
        }
    }
    last_generation = frame->generation;
    last_tick = frame->received_tick;
    last_uptime = message->uptime_ms;
    (void)strcpy(last_boot, message->boot_id);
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
#if defined(SPROUTSYNC_NODE_PROFILE_B)
    if (strcmp(frame->topic, SPROUTSYNC_COMMAND_TOPIC) == 0) {
        ProcessCommand(frame);
        return;
    }
#endif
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
#if defined(SPROUTSYNC_NODE_PROFILE_B)
    outcome = SproutSyncInputStateApplyWithSessions(&input_state, &message, fingerprint, frame->retained,
        frame->received_tick, osKernelGetTickCount(), osKernelGetTickFreq(), SPROUTSYNC_AUTO_ADOPT_STALE_MS);
#else
    outcome = SproutSyncInputStateApply(&input_state, &message, fingerprint, frame->retained,
        frame->received_tick, osKernelGetTickCount(), osKernelGetTickFreq());
#endif
    snapshot = input_state.nodes[(unsigned int)message.source][SproutSyncInputSlotForKind(message.kind)];
    (void)osKernelRestoreLock(previous);
    if (outcome == SPROUTSYNC_INPUT_ACCEPTED && message.kind == SPROUTSYNC_INPUT_C_STATE &&
        message.source == SPROUTSYNC_INPUT_REAL && !frame->retained) LogPostureGap(frame, &message);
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
        if (previous < 0) { input_fault = 1; continue; }
        ReconcileGeneration();
        SproutSyncInputStateExpire(&input_state, osKernelGetTickCount(), osKernelGetTickFreq());
        (void)osKernelRestoreLock(previous);
        if (!input_fault && result == osOK) ProcessFrame(&frame);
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
