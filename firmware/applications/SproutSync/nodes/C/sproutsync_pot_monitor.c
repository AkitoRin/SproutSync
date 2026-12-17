/** C owns the sensor and its two local LEDs even while Wi-Fi is unavailable. */
#include "sproutsync_protocol.h"
#include "sproutsync_pot_monitor.h"

#if defined(SPROUTSYNC_NODE_PROFILE_C) && SPROUTSYNC_POT_TILT_ENABLED

#include <math.h>
#include <stdio.h>
#include "cmsis_os2.h"
#include "wifiiot_gpio.h"
#include "wifiiot_gpio_ex.h"

#define LED_HALF_PERIOD_SAMPLES 2U
#define IMU_RETRY_SAMPLES 5U
#define MAX_SNAPSHOT_AGE_SAMPLES 5U

static SproutSyncPotSnapshot latest;
static uint32_t latest_tick;
static uint32_t sample_ticks;
static uint32_t tick_frequency;
static double upright[3] = {
    SPROUTSYNC_POT_UPRIGHT_X, SPROUTSYNC_POT_UPRIGHT_Y, SPROUTSYNC_POT_UPRIGHT_Z
};

static int SetLeds(int on)
{
    WifiIotGpioValue value = on ? WIFI_IOT_GPIO_VALUE1 : WIFI_IOT_GPIO_VALUE0;
    unsigned int blue = GpioSetOutputVal(WIFI_IOT_GPIO_IDX_7, value);
    unsigned int red = GpioSetOutputVal(WIFI_IOT_GPIO_IDX_8, value);
    return blue == 0U && red == 0U ? 0 : -1;
}

static int PrepareLeds(void)
{
    /* MPU initialization already initializes the SDK GPIO subsystem. */
    if (IoSetFunc(WIFI_IOT_IO_NAME_GPIO_7, WIFI_IOT_IO_FUNC_GPIO_7_GPIO) != 0U ||
        IoSetFunc(WIFI_IOT_IO_NAME_GPIO_8, WIFI_IOT_IO_FUNC_GPIO_8_GPIO) != 0U ||
        SetLeds(0) != 0 ||
        GpioSetDir(WIFI_IOT_GPIO_IDX_7, WIFI_IOT_GPIO_DIR_OUT) != 0U ||
        GpioSetDir(WIFI_IOT_GPIO_IDX_8, WIFI_IOT_GPIO_DIR_OUT) != 0U) return -1;
    return 0;
}

static void SaveSnapshot(const SproutSyncPotSnapshot *snapshot, uint32_t tick)
{
    int32_t previous = osKernelLock();
    if (previous < 0) return;
    latest = *snapshot;
    latest_tick = tick;
    if (previous == 0) (void)osKernelRestoreLock(0);
}

static void PotMonitorTask(void *argument)
{
    SproutSyncPotTiltTracker tracker = {0};
    SproutSyncPotSnapshot snapshot = {.result = SPROUTSYNC_MPU6050_INIT_ERROR};
    uint32_t blink_started = 0;
    uint32_t retry_since = 0;
    int retry_pending = 0;
    int leds_on = 0;
    int leds_ready;

    (void)argument;
    (void)SproutSyncMpu6050Init();
    leds_ready = PrepareLeds() == 0;
    printf("[SproutSync][C] potTilt=enabled dualLed=%s\r\n", leds_ready ? "ready" : "unavailable");

    for (;;) {
        uint32_t now = osKernelGetTickCount();
        if (!retry_pending || (uint32_t)(now - retry_since) >= sample_ticks * IMU_RETRY_SAMPLES) {
            SproutSyncPotTiltState previous = snapshot.state;
            double cosine = 0.0;
            int valid;
            snapshot.result = SproutSyncMpu6050Read(&snapshot.sample);
            now = osKernelGetTickCount();
            retry_pending = snapshot.result == SPROUTSYNC_MPU6050_INIT_ERROR ||
                snapshot.result == SPROUTSYNC_MPU6050_I2C_ERROR;
            if (retry_pending) retry_since = now;
            valid = snapshot.result == SPROUTSYNC_MPU6050_OK;
            if (valid) cosine = SproutSyncMpu6050GravityCosine(snapshot.sample.accel, upright);
            snapshot.state = SproutSyncPotTiltUpdate(&tracker, cosine, valid, now, tick_frequency);
            snapshot.upright_ready = tracker.upright_ready;
            if (snapshot.state != previous) {
                snapshot.confirmed_pose = snapshot.sample;
                blink_started = now;
                printf("[SproutSync][C] potTilt=%s\r\n",
                    snapshot.state == SPROUTSYNC_POT_TILT_TIPPED ? "TIPPED" : "UPRIGHT");
            }
            SaveSnapshot(&snapshot, now);
        }

        int on = snapshot.state == SPROUTSYNC_POT_TILT_TIPPED &&
            ((uint32_t)(now - blink_started) / (sample_ticks * LED_HALF_PERIOD_SAMPLES)) % 2U == 0U;
        if (leds_ready && on != leds_on) {
            if (SetLeds(on) != 0) {
                (void)SetLeds(0);
                leds_ready = 0;
                printf("[SproutSync][C] dualLed output failed\r\n");
            }
            leds_on = on;
        }
        osDelay(sample_ticks);
    }
}

int SproutSyncPotMonitorStart(void)
{
    osThreadAttr_t attr = {0};
    uint32_t frequency = osKernelGetTickFreq();
    double length = sqrt(upright[0] * upright[0] + upright[1] * upright[1] + upright[2] * upright[2]);
    if (!isfinite(length) || length < 0.99 || length > 1.01 || frequency == 0U) return -1;
    for (unsigned int i = 0; i < 3U; ++i) upright[i] /= length;
    tick_frequency = frequency;
    sample_ticks = (uint32_t)(((uint64_t)tick_frequency * SPROUTSYNC_POT_SAMPLE_PERIOD_MS + 999ULL) / 1000ULL);
    latest.result = SPROUTSYNC_MPU6050_INIT_ERROR;
    attr.name = "PotMonitor";
    attr.stack_size = 4096;
    attr.priority = osPriorityNormal;
    return osThreadNew(PotMonitorTask, NULL, &attr) == NULL ? -1 : 0;
}

void SproutSyncPotMonitorSnapshot(SproutSyncPotSnapshot *snapshot)
{
    uint32_t tick;
    int32_t previous = osKernelLock();
    if (previous < 0) {
        *snapshot = (SproutSyncPotSnapshot){.result = SPROUTSYNC_MPU6050_INIT_ERROR};
        return;
    }
    *snapshot = latest;
    tick = latest_tick;
    if (previous == 0) (void)osKernelRestoreLock(0);
    if (snapshot->result == SPROUTSYNC_MPU6050_OK &&
        (uint32_t)(osKernelGetTickCount() - tick) > sample_ticks * MAX_SNAPSHOT_AGE_SAMPLES) {
        snapshot->result = SPROUTSYNC_MPU6050_INIT_ERROR;
        snapshot->upright_ready = 0;
    }
}

#endif
