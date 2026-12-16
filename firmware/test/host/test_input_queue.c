/**
 * @file test_input_queue.c
 * @brief 用可控 CMSIS 队列检查生产工作任务的拷贝、代次和错误路径。
 * JSON 解析在另一组真实 cJSON 测试中验证；本文件不运行 LiteOS 或真实网络。
 */
#include <assert.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
static int HostPrintf(const char *format, ...);
#define printf HostPrintf
#include "../../applications/SproutSync/nodes/B/sproutsync_inputs.c"
#undef printf

static InputFrame queued[INPUT_QUEUE_DEPTH];
static unsigned int count;
static uint32_t ticks;
static int lock_depth;
static int fail_lock, fail_queue, fail_thread, parse_fail, interrupt_parse;
static int parse_count;
static SproutSyncInputMessage parsed;
static const char *expected_topic;
static char expected_payload[32];
static char last_log[256];

static int HostPrintf(const char *format, ...)
{
    va_list args;
    assert(lock_depth == 0);
    va_start(args, format);
    int result = vsnprintf(last_log, sizeof(last_log), format, args);
    va_end(args);
    assert(result >= 0 && (size_t)result < sizeof(last_log));
    return result;
}
uint32_t osKernelGetTickCount(void) { return ticks; }
uint32_t osKernelGetTickFreq(void) { return 100U; }
int32_t osKernelLock(void)
{
    if (fail_lock) return -1;
    int32_t old = lock_depth;
    lock_depth = 1;
    return old;
}
int32_t osKernelRestoreLock(int32_t state)
{ assert(state == 0 || state == 1); lock_depth = state; return state; }
osMessageQueueId_t osMessageQueueNew(uint32_t size, uint32_t item_size, const void *attributes)
{ (void)attributes; assert(size == INPUT_QUEUE_DEPTH && item_size == sizeof(InputFrame)); return fail_queue ? NULL : queued; }
osStatus_t osMessageQueueDelete(osMessageQueueId_t queue)
{ assert(queue == queued); count = 0; return osOK; }
osStatus_t osMessageQueuePut(osMessageQueueId_t queue, const void *message, uint8_t priority, uint32_t timeout)
{
    assert(queue == queued && priority == 0 && timeout == 0 && lock_depth == 1);
    if (count == INPUT_QUEUE_DEPTH) return -1;
    queued[count++] = *(const InputFrame *)message;
    return osOK;
}
osStatus_t osMessageQueueGet(osMessageQueueId_t queue, void *message, uint8_t *priority, uint32_t timeout)
{
    (void)priority; (void)timeout;
    assert(queue == queued);
    if (count == 0) return -1;
    *(InputFrame *)message = queued[0];
    memmove(queued, queued + 1, (--count) * sizeof(InputFrame));
    return osOK;
}
void *osThreadNew(osThreadFunc_t function, void *argument, const osThreadAttr_t *attributes)
{ assert(function == InputTask && argument == NULL && attributes->stack_size == 8192); return fail_thread ? NULL : queued; }
int SproutSyncInputParse(const char *topic, const char *payload, size_t length, SproutSyncInputMessage *out)
{
    assert(lock_depth == 0);
    assert(strcmp(topic, expected_topic) == 0);
    assert(strlen(expected_payload) == length && memcmp(payload, expected_payload, length) == 0);
    ++parse_count;
    if (interrupt_parse) SproutSyncInputsInvalidate();
    if (parse_fail) return -1;
    *out = parsed;
    return 0;
}

static void Reset(void)
{
    count = ticks = input_generation = applied_generation = 0;
    input_queue = NULL; input_fault = 0;
    fail_lock = fail_queue = fail_thread = parse_fail = interrupt_parse = parse_count = 0;
    memset(&parsed, 0, sizeof(parsed));
    parsed.source = SPROUTSYNC_INPUT_SIM;
    strcpy(parsed.boot_id, "sim-a-one"); parsed.lux_present = parsed.lux_valid = 1;
    parsed.lux_quality_present = parsed.lux_quality_ok = 1;
    parsed.lux = 35; parsed.seq = 1; parsed.uptime_ms = 1000;
    expected_topic = "sproutsync/v1/telemetry/A";
    strcpy(expected_payload, "abc");
}
static int Enqueue(char *payload)
{
    return SproutSyncInputsEnqueue(expected_topic, strlen(expected_topic), payload, 3U, 0, 0, 0);
}
static void Drain(void)
{
    InputFrame frame;
    while (osMessageQueueGet(input_queue, &frame, NULL, 0U) == osOK) ProcessFrame(&frame);
}

static void TestCAngleObservation(void)
{
    char payload[] = "abc";
    Reset();
    assert(SproutSyncInputsStart() == 0);
    parsed.kind = SPROUTSYNC_INPUT_A_TELEMETRY;
    parsed.soil_quality_present = parsed.soil_calibrating = 1;
    parsed.soil_raw_present = parsed.soil_raw_valid = 1;
    parsed.soil_raw = 1420U;
    assert(Enqueue(payload) == 0);
    Drain();
    assert(strstr(last_log, "soil=calibrating raw=1420 observed=0 controlAllowed=0") != NULL);
    SproutSyncInputObservation *soil = &input_state.nodes[SPROUTSYNC_INPUT_SIM][SPROUTSYNC_INPUT_A_SLOT];
    assert(soil->soil_calibrating && soil->soil_raw_valid && soil->soil_raw == 1420U);

    expected_topic = "sproutsync/v1/state/C";
    parsed.kind = SPROUTSYNC_INPUT_C_STATE;
    strcpy(parsed.boot_id, "sim-c-one");
    parsed.seq = 2;
    parsed.uptime_ms = 2000;
    parsed.cover_present = parsed.imu_quality_present = parsed.imu_valid = 1;
    parsed.cover_state = SPROUTSYNC_COVER_CLOSED;
    assert(Enqueue(payload) == 0);
    Drain();
    SproutSyncInputObservation *cover = &input_state.nodes[SPROUTSYNC_INPUT_SIM][SPROUTSYNC_INPUT_C_COVER_SLOT];
    assert(cover->field_observed && cover->cover_state == SPROUTSYNC_COVER_CLOSED);

    expected_topic = "sproutsync/v1/telemetry/C";
    parsed.kind = SPROUTSYNC_INPUT_C_TELEMETRY;
    parsed.seq = 1;
    parsed.uptime_ms = 1000;
    parsed.cover_present = 0;
    parsed.pitch_valid = parsed.roll_valid = 1;
    parsed.pitch_deg = 12.5;
    parsed.roll_deg = -3.25;
    assert(Enqueue(payload) == 0);
    Drain();
    assert(strstr(last_log, "pitchDeg=12.5 rollDeg=-3.25 controlAllowed=0") != NULL);
    assert(Enqueue(payload) == 0);
    Drain();
    assert(strstr(last_log, "result=duplicate seq=1 observed=0") != NULL);

    parsed.seq = 3;
    parsed.uptime_ms = 3000;
    parsed.imu_valid = parsed.pitch_valid = parsed.roll_valid = 0;
    assert(Enqueue(payload) == 0);
    Drain();
    assert(strstr(last_log, "pitchDeg=null rollDeg=null controlAllowed=0") != NULL);
    assert(cover->field_observed && cover->cover_state == SPROUTSYNC_COVER_CLOSED && cover->highest_seq == 2);
    assert(soil->soil_calibrating && soil->soil_raw_valid && soil->soil_raw == 1420U);
}

int main(void)
{
    Reset(); fail_queue = 1; assert(SproutSyncInputsStart() == -1 && input_queue == NULL);
    Reset(); fail_thread = 1; assert(SproutSyncInputsStart() == -1 && input_queue == NULL);
    Reset(); assert(SproutSyncInputsStart() == 0);
    char payload[] = "abc";
    assert(Enqueue(payload) == 0); memset(payload, 'x', 3); Drain();
    assert(input_state.nodes[1][0].field_observed && parse_count == 1);
    strcpy(payload, "abc");
    for (unsigned int i = 0; i < INPUT_QUEUE_DEPTH; ++i) assert(Enqueue(payload) == 0);
    assert(Enqueue(payload) == -1); Drain();
    assert(parse_count == 1 && !input_state.nodes[1][0].field_observed);
    parsed.seq = 2; parsed.uptime_ms = 2000;
    assert(Enqueue(payload) == 0); Drain(); assert(input_state.nodes[1][0].field_observed);
    assert(Enqueue(payload) == 0); SproutSyncInputsInvalidate(); Drain();
    assert(!input_state.nodes[1][0].field_observed);
    parsed.seq = 3; parsed.uptime_ms = 3000; interrupt_parse = 1;
    assert(Enqueue(payload) == 0); Drain();
    assert(input_state.nodes[1][0].highest_seq == 2 && !input_state.nodes[1][0].field_observed);
    interrupt_parse = 0; parse_fail = 1;
    assert(Enqueue(payload) == 0); Drain(); assert(input_state.nodes[1][0].highest_seq == 2);
    parse_fail = 0;
    assert(Enqueue(payload) == 0); ticks = 3001; Drain();
    assert(input_state.nodes[1][0].highest_seq == 2);
    assert(SproutSyncInputsEnqueue("x", 64, payload, 3, 0, 0, 0) == -1);
    assert(SproutSyncInputsEnqueue("x", 1, payload, 769, 0, 0, 0) == -1);
    assert(SproutSyncInputsEnqueue(NULL, 1, payload, 3, 0, 0, 0) == -1);
    fail_lock = 1; assert(Enqueue(payload) == -1 && input_fault);
    assert(lock_depth == 0);
    TestCAngleObservation();
    puts("PASS input queue: deep copy, bounds, overflow, epochs, parse race, backlog, lock/start failures, C angles");
    return 0;
}
