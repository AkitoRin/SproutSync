/**
 * @file test_timing.c
 * @brief 在 100/1000 Hz 模拟时钟下检查实际生产代码的毫秒换算和采样等待。
 *
 * 测试不访问真实传感器或网络；主机替身不能代替 SDK 编译和真机采样周期验收。
 */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>

#include "../../applications/SproutSync/common/runtime/sproutsync_main.c"

static uint32_t tick_frequency;
static uint32_t ticks_now;
static uint32_t maximum_network_wait;
static int yield_failure;
static int disconnect_count;
static int immediate_yield;
static int pending_calls;

uint32_t osKernelGetTickCount(void) { return ticks_now; }
uint32_t osKernelGetTickFreq(void) { return tick_frequency; }
int osDelay(uint32_t ticks) { ticks_now += ticks; return 0; }

int SproutSyncMqttYield(SproutSyncMqtt *mqtt, int timeout_ms)
{
    (void)mqtt;
    assert(timeout_ms > 0 && timeout_ms <= 100);
    if ((uint32_t)timeout_ms > maximum_network_wait) maximum_network_wait = (uint32_t)timeout_ms;
    if (yield_failure) return -1;
    if (!immediate_yield) ticks_now += MillisecondsToTicks((uint32_t)timeout_ms);
    return 0;
}

void SproutSyncMqttDisconnect(SproutSyncMqtt *mqtt)
{
    mqtt->connected = 0;
    ++disconnect_count;
}

/* 本测试只调用等待与换算函数；若误启动生产任务，立即失败。 */
int SproutSyncBuildBootId(char *buffer, size_t capacity)
{ (void)buffer; (void)capacity; assert(!"Unexpected boot identifier generation"); return -1; }
int SproutSyncWifiConnect(void) { assert(!"Unexpected Wi-Fi call"); return -1; }
int SproutSyncInputsStart(void) { assert(!"Unexpected input task start"); return -1; }
int SproutSyncNodeStart(void) { return 0; }
int SproutSyncNodeHardwareInit(void) { assert(!"Unexpected node hardware initialization"); return -1; }
int SproutSyncNodePublishCycle(SproutSyncMqtt *mqtt, const char *boot_id,
    uint64_t *seq, uint64_t uptime_ms)
{
    (void)mqtt; (void)boot_id; (void)seq; (void)uptime_ms;
    assert(!"Unexpected node publish");
    return -1;
}
int SproutSyncNodePublishPending(SproutSyncMqtt *mqtt, const char *boot_id, uint64_t *seq, uint64_t uptime_ms)
{
    (void)mqtt; (void)boot_id; (void)seq; (void)uptime_ms;
    ++pending_calls;
    return 0;
}
int SproutSyncBh1750Init(void) { assert(!"Unexpected sensor initialization"); return -1; }
int SproutSyncBh1750Read(float *lux) { (void)lux; assert(!"Unexpected sensor read"); return -1; }
int SproutSyncMqttConnect(SproutSyncMqtt *mqtt) { (void)mqtt; assert(!"Unexpected MQTT connect"); return -1; }
int SproutSyncMqttPublishTelemetry(SproutSyncMqtt *mqtt, const char *boot, uint64_t seq,
    uint64_t uptime, int valid, float lux)
{
    (void)mqtt; (void)boot; (void)seq; (void)uptime; (void)valid; (void)lux;
    assert(!"Unexpected telemetry publish");
    return -1;
}
void *osThreadNew(osThreadFunc_t function, void *argument, const osThreadAttr_t *attributes)
{
    (void)function; (void)argument; (void)attributes;
    assert(!"Unexpected thread creation");
    return NULL;
}

int main(void)
{
    const uint32_t frequencies[] = {100U, 1000U};
    SproutSyncMqtt mqtt = {0};
    for (size_t i = 0; i < sizeof(frequencies) / sizeof(frequencies[0]); ++i) {
        tick_frequency = frequencies[i];
        assert(MillisecondsToTicks(0) == 0);
        assert(MillisecondsToTicks(1) >= 1);
        assert(MillisecondsToTicks(1000) == tick_frequency);
        assert(MillisecondsToTicks(5000) == tick_frequency * 5U);
        for (int immediate = 0; immediate <= 1; ++immediate) {
            ticks_now = last_uptime_tick = 0;
            uptime_ticks = 0;
            pending_calls = 0;
            immediate_yield = immediate;
            mqtt.connected = 1;
            WaitForTelemetryDeadline(&mqtt, 10000, NULL, NULL);
            assert(UptimeMs() >= 10000 && UptimeMs() <= 10020);
            assert(ticks_now >= tick_frequency * 10U);
            assert(maximum_network_wait <= 50U && pending_calls > 0);
        }
    }
    yield_failure = 1;
    ticks_now = last_uptime_tick = 0;
    uptime_ticks = 0;
    mqtt.connected = 1;
    WaitForTelemetryDeadline(&mqtt, 10000, NULL, NULL);
    assert(mqtt.connected == 0 && disconnect_count == 1 && ticks_now == 0);
    ticks_now = UINT32_MAX - 10U;
    uint64_t before_wrap = UptimeMs();
    ticks_now += 30U;
    assert(UptimeMs() == before_wrap + 30U);
    tick_frequency = 0;
    assert(MillisecondsToTicks(5) == 1);
    puts("PASS timing: 100/1000 Hz, pending B sends, 10-second deadline, disconnect, wrap");
    return 0;
}
