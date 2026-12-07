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
static char expected_payload[32];

static int HostPrintf(const char *format, ...)
{
    char line[256];
    va_list args;
    assert(lock_depth == 0);
    va_start(args, format);
    int result = vsnprintf(line, sizeof(line), format, args);
    va_end(args);
    assert(result >= 0 && (size_t)result < sizeof(line));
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
    assert(strcmp(topic, "sproutsync/v1/telemetry/A") == 0);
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
    strcpy(expected_payload, "abc");
}
static int Enqueue(char *payload)
{
    const char *topic = "sproutsync/v1/telemetry/A";
    return SproutSyncInputsEnqueue(topic, strlen(topic), payload, 3U, 0, 0, 0);
}
static void Drain(void)
{
    InputFrame frame;
    while (osMessageQueueGet(input_queue, &frame, NULL, 0U) == osOK) ProcessFrame(&frame);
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
    puts("PASS input queue: deep copy, bounds, overflow, epochs, parse race, backlog, lock/start failures");
    return 0;
}
