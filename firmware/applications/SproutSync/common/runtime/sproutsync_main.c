/**
 * @file sproutsync_main.c
 * @brief A/B/C 共用的启动、网络重连和周期调度。
 *
 * 传感器初始化、采集和消息类型由 nodes/ 下的当前节点决定。本文件不直接
 * 依赖 BH1750/MPU6050，不订阅 command，也不控制执行器。
 */
#include <stdio.h>
#include <stdint.h>
#include <string.h>

#include "cmsis_os2.h"
#include "ohos_init.h"

#include "sproutsync_boot.h"
#include "sproutsync_mqtt.h"
#include "sproutsync_protocol.h"
#include "sproutsync_wifi.h"
#include "sproutsync_node_hooks.h"

#define SPROUTSYNC_TELEMETRY_PERIOD_MS 10000ULL
#if defined(SPROUTSYNC_NODE_PROFILE_B)
#define SPROUTSYNC_MQTT_YIELD_MAX_MS 50
#else
#define SPROUTSYNC_MQTT_YIELD_MAX_MS 100
#endif

/**
 * 将毫秒向上换算为内核 tick，避免把 osDelay 的参数误认为毫秒。
 *
 * @return 非零等待至少占一个 tick；零毫秒返回零。
 */
static uint32_t MillisecondsToTicks(uint32_t milliseconds)
{
    uint64_t ticks;

    if (milliseconds == 0U) {
        return 0;
    }
    ticks = ((uint64_t)milliseconds * osKernelGetTickFreq() + 999ULL) / 1000ULL;
    if (ticks == 0U) {
        return 1;
    }
    /* UINT32_MAX 在 CMSIS 中表示永久等待，不作为普通延迟值。 */
    return ticks >= UINT32_MAX ? UINT32_MAX - 1U : (uint32_t)ticks;
}

/**
 * 将 CMSIS 内核 tick 计数转换为协议要求的毫秒字段。
 *
 * @return 相对运行时间，单位为毫秒，不是 UTC 墙上时钟。
 */
static uint32_t last_uptime_tick;
static uint64_t uptime_ticks;

static uint64_t UptimeMs(void)
{
    uint32_t tick = osKernelGetTickCount();
    uint32_t frequency = osKernelGetTickFreq();
    if (frequency == 0) {
        return 0;
    }
    /* Only the MQTT task calls this function. Keep deadlines and envelopes monotonic at tick wrap. */
    uptime_ticks += (uint32_t)(tick - last_uptime_tick);
    last_uptime_tick = tick;
    return (uptime_ticks / frequency) * 1000ULL + ((uptime_ticks % frequency) * 1000ULL) / frequency;
}

/**
 * 在下一次采样的绝对截止时间前处理 MQTT，并有界让出 CPU。
 *
 * MQTTYield 的单位是毫秒，osDelay 的单位是 tick。每次根据真实时钟重新
 * 计算剩余时间，避免按循环次数累计等待误差；网络断开时交回外层重连。
 */
static void WaitForTelemetryDeadline(
    SproutSyncMqtt *mqtt, uint64_t deadline_ms, const char *boot_id, uint64_t *seq)
{
#if !defined(SPROUTSYNC_NODE_PROFILE_C) && !defined(SPROUTSYNC_NODE_PROFILE_B)
    (void)boot_id;
    (void)seq;
#endif
    for (;;) {
        uint64_t now = UptimeMs();
        uint64_t remaining;
        int timeout_ms;

        if (now >= deadline_ms) {
            return;
        }
#if defined(SPROUTSYNC_NODE_PROFILE_C) || defined(SPROUTSYNC_NODE_PROFILE_B)
        if (SproutSyncNodePublishPending(mqtt, boot_id, seq, now) != 0) {
            SproutSyncMqttDisconnect(mqtt);
            return;
        }
        now = UptimeMs();
        if (now >= deadline_ms) return;
#endif
        remaining = deadline_ms - now;
        timeout_ms = remaining < SPROUTSYNC_MQTT_YIELD_MAX_MS ?
            (int)remaining : SPROUTSYNC_MQTT_YIELD_MAX_MS;
        if (SproutSyncMqttYield(mqtt, timeout_ms) != 0) {
            SproutSyncMqttDisconnect(mqtt);
            return;
        }
        if (UptimeMs() < deadline_ms) {
            /* 网络调用可能立即返回，至少让出一个 tick，避免忙等。 */
            osDelay(1);
        }
    }
}

/**
 * 运行 Wi-Fi、传感器、MQTT 重连和遥测发布循环。
 *
 * 传感器失败时发布对应角色的 null 数值和 invalid 质量标记。
 * 传输失败会触发重连，但绝不会发送命令。
 */
static void SproutSyncTask(void *argument)
{
    char boot_id[SPROUTSYNC_BOOT_ID_BUFFER_SIZE] = {0};
    uint64_t seq = 0;
    uint64_t next_sample_ms = 0;
    SproutSyncMqtt mqtt = {0};

    (void)argument;
#if defined(SPROUTSYNC_NODE_PROFILE_B)
    /* The OFF latches and control task are established before RNG or network work. */
    if (SproutSyncNodeStart() != 0 || SproutSyncNodeHardwareInit() != 0) {
        printf("[SproutSync][BOOT] node task failed; stopping\r\n");
        return;
    }
#endif
    /* 只在本次任务启动时生成；下面的 MQTT 重连循环复用同一个会话。 */
    if (SproutSyncBuildBootId(boot_id, sizeof(boot_id)) != 0) {
        printf("[SproutSync][BOOT] bootId generation failed; publishing disabled\r\n");
        return;
    }
    printf("[SproutSync][BOOT] node=%s bootId=%s\r\n", SPROUTSYNC_NODE_ID, boot_id);
#if !defined(SPROUTSYNC_NODE_PROFILE_B)
    if (SproutSyncNodeStart() != 0) {
        printf("[SproutSync][BOOT] node task failed; stopping\r\n");
        return;
    }
#endif

    if (SproutSyncWifiConnect() != 0) {
        printf("[SproutSync][BOOT] Wi-Fi failed; stopping\r\n");
        return;
    }
#if !defined(SPROUTSYNC_NODE_PROFILE_B)
    if (SproutSyncNodeHardwareInit() != 0) {
        printf("[SproutSync][BOOT] node hardware init failed; stopping\r\n");
        return;
    }
#endif

    for (;;) {
        int rc;

        if (!mqtt.connected) {
            rc = SproutSyncMqttConnect(&mqtt);
            if (rc != 0) {
                printf("[SproutSync][BOOT] MQTT reconnect failed; retry Wi-Fi\r\n");
                (void)SproutSyncWifiConnect();
                osDelay(MillisecondsToTicks(5000));
                continue;
            }
            /* 首次连接或重连后建立新的采样时间基准，不补发离线期间的采样。 */
            next_sample_ms = UptimeMs();
        }

        rc = SproutSyncNodePublishCycle(&mqtt, boot_id, &seq, UptimeMs());
        if (rc != 0) {
            SproutSyncMqttDisconnect(&mqtt);
            osDelay(MillisecondsToTicks(5000));
            continue;
        }

        next_sample_ms += SPROUTSYNC_TELEMETRY_PERIOD_MS;
        if (next_sample_ms <= UptimeMs()) {
            /* 单次采样/发送超时则重排下一周期，避免密集补发。 */
            next_sample_ms = UptimeMs() + SPROUTSYNC_TELEMETRY_PERIOD_MS;
        }
        WaitForTelemetryDeadline(&mqtt, next_sample_ms, boot_id, &seq);
    }
}

/**
 * 向 LiteOS 应用框架注册 SproutSync 任务。
 */
static void SproutSyncStart(void)
{
    osThreadAttr_t attr = {0};

    attr.name = "SproutSyncTask";
    attr.stack_size = 12288;
    attr.priority = osPriorityNormal;

    if (osThreadNew((osThreadFunc_t)SproutSyncTask, NULL, &attr) == NULL) {
        printf("[SproutSync][BOOT] task creation failed\r\n");
    }
}

APP_FEATURE_INIT(SproutSyncStart);
