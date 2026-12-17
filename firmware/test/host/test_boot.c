/**
 * @file test_boot.c
 * @brief 检查启动标识格式、随机源错误和重连时的会话保持。
 *
 * 使用确定性的 TRNG 替身驱动生产代码，只验证控制流与编码边界，不验证
 * 真实硬件熵质量。所有 Wi-Fi、传感器和 MQTT 操作都是主机替身。
 */
#include <assert.h>
#include <setjmp.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define SPROUTSYNC_BUILD_TAG "1a2b3c4"
#include "../../applications/SproutSync/common/identity/sproutsync_boot.c"
#include "../../applications/SproutSync/common/runtime/sproutsync_main.c"

static unsigned int random_calls;
static uint32_t random_result;
static int zero_random;
static unsigned int random_seed;
static unsigned int wifi_calls;
static unsigned int mqtt_connect_calls;
static unsigned int publish_calls;
static unsigned int disconnect_calls;
static unsigned int failed_connections_remaining;
static uint32_t ticks_now;
static jmp_buf stop_task;
static char first_boot[SPROUTSYNC_BOOT_ID_BUFFER_SIZE];
static uint64_t first_seq;

hi_u32 hi_cipher_trng_get_random_bytes(hi_u8 *random_bytes, hi_u32 size)
{
    assert(size == 16U);
    ++random_calls;
    for (size_t i = 0; i < size; ++i) {
        random_bytes[i] = zero_random ? 0U : (unsigned char)(random_seed + i);
    }
    ++random_seed;
    /* 错误路径仍填充非零数据，检查生产代码不会误用部分失败输出。 */
    return random_result;
}

uint32_t osKernelGetTickCount(void) { return ticks_now; }
uint32_t osKernelGetTickFreq(void) { return 100U; }
int osDelay(uint32_t ticks) { ticks_now += ticks; return 0; }
void *osThreadNew(osThreadFunc_t function, void *argument, const osThreadAttr_t *attributes)
{
    (void)function; (void)argument; (void)attributes;
    assert(!"Unexpected thread creation");
    return NULL;
}
int SproutSyncInputsStart(void) { return 0; }
int SproutSyncNodeStart(void) { return 0; }
int SproutSyncNodeHardwareInit(void) { return 0; }
int SproutSyncNodePublishCycle(SproutSyncMqtt *mqtt, const char *boot_id,
    uint64_t *seq, uint64_t uptime_ms)
{
    (void)mqtt; (void)uptime_ms;
    ++publish_calls;
    if (publish_calls == 1U) {
        (void)strcpy(first_boot, boot_id);
        first_seq = *seq;
        ++(*seq);
        return -1;
    }
    assert(strcmp(first_boot, boot_id) == 0);
    assert(first_seq == 0U && *seq == 1U);
    ++(*seq);
    longjmp(stop_task, 1);
}
int SproutSyncWifiConnect(void) { ++wifi_calls; return 0; }
int SproutSyncNodePublishPending(SproutSyncMqtt *mqtt, const char *boot_id, uint64_t *seq, uint64_t uptime_ms)
{
    (void)mqtt; (void)boot_id; (void)seq; (void)uptime_ms;
    assert(!"Unexpected pending publish during reconnect test");
    return -1;
}
int SproutSyncBh1750Init(void) { return 0; }
int SproutSyncBh1750Read(float *lux) { *lux = 42.5f; ticks_now += 18U; return 0; }
int SproutSyncMqttConnect(SproutSyncMqtt *mqtt)
{
    ++mqtt_connect_calls;
    if (failed_connections_remaining > 0U) {
        --failed_connections_remaining;
        return -1;
    }
    mqtt->connected = 1;
    return 0;
}
void SproutSyncMqttDisconnect(SproutSyncMqtt *mqtt)
{
    ++disconnect_calls;
    mqtt->connected = 0;
}
int SproutSyncMqttYield(SproutSyncMqtt *mqtt, int timeout_ms)
{
    (void)mqtt;
    ticks_now += MillisecondsToTicks((uint32_t)timeout_ms);
    return 0;
}
int SproutSyncMqttPublishTelemetry(SproutSyncMqtt *mqtt, const char *boot_id, uint64_t seq,
    uint64_t uptime_ms, int lux_valid, float lux)
{
    (void)mqtt; (void)uptime_ms; (void)lux_valid; (void)lux;
    ++publish_calls;
    if (publish_calls == 1U) {
        (void)strcpy(first_boot, boot_id);
        first_seq = seq;
        return -1; /* 促使生产任务再次建立 MQTT 连接。 */
    }
    assert(strcmp(first_boot, boot_id) == 0);
    assert(first_seq == 0U && seq == 1U);
    longjmp(stop_task, 1);
}

static void ResetStub(void)
{
    random_calls = 0;
    random_result = 0;
    zero_random = 0;
    random_seed = 1;
    wifi_calls = 0;
    mqtt_connect_calls = 0;
    publish_calls = 0;
    disconnect_calls = 0;
    failed_connections_remaining = 0;
    ticks_now = 0;
    last_uptime_tick = 0;
    uptime_ticks = 0;
}

static void AssertCleared(const char *buffer, size_t capacity)
{
    for (size_t i = 0; i < capacity; ++i) assert(buffer[i] == '\0');
}

static void TestFormatAndArguments(void)
{
    char first[SPROUTSYNC_BOOT_ID_BUFFER_SIZE];
    char second[SPROUTSYNC_BOOT_ID_BUFFER_SIZE];
    char exact[sizeof(SPROUTSYNC_BOOT_ID_PREFIX) + 32U];
    char short_output[sizeof(exact) - 1U];
    char unchanged = 'Z';

    ResetStub();
    assert(SproutSyncBuildBootId(NULL, sizeof(first)) == -1);
    assert(SproutSyncBuildBootId(&unchanged, 0U) == -1 && unchanged == 'Z');
    (void)memset(short_output, 'X', sizeof(short_output));
    assert(SproutSyncBuildBootId(short_output, sizeof(short_output)) == -1);
    AssertCleared(short_output, sizeof(short_output));
    assert(random_calls == 0U);

    assert(SproutSyncBuildBootId(exact, sizeof(exact)) == 0);
    assert(strcmp(exact, SPROUTSYNC_BOOT_ID_PREFIX "0102030405060708090a0b0c0d0e0f10") == 0);
    assert(strlen(exact) == strlen(SPROUTSYNC_BOOT_ID_PREFIX) + 32U);
    assert(SproutSyncBuildBootId(first, sizeof(first)) == 0);
    assert(SproutSyncBuildBootId(second, sizeof(second)) == 0);
    assert(strcmp(first, second) != 0 && random_calls == 3U);
    assert(strspn(first + strlen(SPROUTSYNC_BOOT_ID_PREFIX), "0123456789abcdef") == 32U);
}

static void TestRandomFailures(void)
{
    /* 与 SDK 头文件中的未初始化、无可用随机数、超时错误码一致。 */
    const uint32_t errors[] = {0x80001240U, 0x80001243U, 0x80001246U};
    char buffer[SPROUTSYNC_BOOT_ID_BUFFER_SIZE];

    ResetStub();
    for (size_t i = 0; i < sizeof(errors) / sizeof(errors[0]); ++i) {
        random_result = errors[i];
        (void)memset(buffer, 'X', sizeof(buffer));
        assert(SproutSyncBuildBootId(buffer, sizeof(buffer)) == -1);
        AssertCleared(buffer, sizeof(buffer));
    }
    random_result = 0;
    zero_random = 1;
    assert(SproutSyncBuildBootId(buffer, sizeof(buffer)) == -1);
    AssertCleared(buffer, sizeof(buffer));

    ResetStub();
    random_result = 0x80001243U;
    SproutSyncTask(NULL);
    assert(random_calls == 1U && wifi_calls == 0U && mqtt_connect_calls == 0U && publish_calls == 0U);
    ResetStub();
    zero_random = 1;
    SproutSyncTask(NULL);
    assert(random_calls == 1U && wifi_calls == 0U && mqtt_connect_calls == 0U && publish_calls == 0U);
}

static void TestReconnectKeepsSession(void)
{
    ResetStub();
    failed_connections_remaining = 1;
    if (setjmp(stop_task) == 0) {
        SproutSyncTask(NULL);
        assert(!"Task should stop through the controlled second publish");
    }
    assert(random_calls == 1U);
    assert(mqtt_connect_calls == 3U && publish_calls == 2U && disconnect_calls == 1U);
    assert(strncmp(first_boot, SPROUTSYNC_BOOT_ID_PREFIX, strlen(SPROUTSYNC_BOOT_ID_PREFIX)) == 0);
}

int main(void)
{
    TestFormatAndArguments();
    TestRandomFailures();
    TestReconnectKeepsSession();
    puts("PASS boot: A/B prefix, 128-bit hex, bounded output, random errors, zero buffer, reconnect session");
    return 0;
}
