/** @file test_pot_monitor.c @brief 无网络时的 C 板采样、双闪及恢复验证。 */
#include <assert.h>
#include <math.h>
#include <setjmp.h>
#include <stdio.h>
#include <stdint.h>

#define SPROUTSYNC_POT_UPRIGHT_X (-0.0126241352078)
#define SPROUTSYNC_POT_UPRIGHT_Y 0.984213764428
#define SPROUTSYNC_POT_UPRIGHT_Z (-0.176532991594)
#include "../../applications/SproutSync/nodes/C/sproutsync_pot_monitor.c"

static jmp_buf finish_task;
static osThreadFunc_t task;
static uint32_t now_tick = UINT32_MAX - 120U;
static unsigned int iterations;
static unsigned int imu_inits;
static unsigned int last_imu_read;
static int scheduler_locked;
static WifiIotGpioValue blue;
static WifiIotGpioValue red;

uint32_t osKernelGetTickCount(void) { return now_tick; }
uint32_t osKernelGetTickFreq(void) { return 100U; }

int32_t osKernelLock(void)
{
    int32_t previous = scheduler_locked;
    scheduler_locked = 1;
    return previous;
}

int32_t osKernelRestoreLock(int32_t state)
{
    assert(scheduler_locked && state == 0);
    scheduler_locked = 0;
    return 0;
}

void *osThreadNew(osThreadFunc_t function, void *argument, const osThreadAttr_t *attributes)
{
    assert(function != NULL && argument == NULL && attributes != NULL && attributes->stack_size > 0U);
    task = function;
    return &now_tick;
}

int SproutSyncMpu6050Init(void)
{
    assert(!scheduler_locked && imu_inits == 0U);
    ++imu_inits;
    return 0;
}

SproutSyncMpu6050Result SproutSyncMpu6050Read(SproutSyncMpu6050Sample *sample)
{
    assert(!scheduler_locked && imu_inits == 1U && sample);
    last_imu_read = iterations;
    if (iterations == 261U) return SPROUTSYNC_MPU6050_I2C_ERROR;
    assert(iterations < 261U || iterations >= 266U);
    /* One 24.8 s tip followed by recovery, then a tip held long enough to alarm. */
    int tilted = (iterations >= 5U && iterations <= 129U) ||
        (iterations >= 135U && iterations <= 266U);
    *sample = (SproutSyncMpu6050Sample){.accel = {tilted ? 1 : 0, 0, 0},
        .pitch_deg = tilted ? -20.0f : 0.7f, .roll_deg = tilted ? 47.5f : 100.2f};
    return SPROUTSYNC_MPU6050_OK;
}

double SproutSyncMpu6050GravityCosine(const int16_t accel[3], const double reference[3])
{
    assert(!scheduler_locked && fabs(reference[1] - 0.984213764428) < 1e-6);
    return accel[0] ? 0.13 : 1.0;
}

unsigned int IoSetFunc(WifiIotIoName id, unsigned char function)
{
    assert(!scheduler_locked && imu_inits == 1U);
    assert((id == WIFI_IOT_IO_NAME_GPIO_7 && function == WIFI_IOT_IO_FUNC_GPIO_7_GPIO) ||
        (id == WIFI_IOT_IO_NAME_GPIO_8 && function == WIFI_IOT_IO_FUNC_GPIO_8_GPIO));
    return 0;
}

unsigned int GpioSetDir(WifiIotGpioIdx id, WifiIotGpioDir direction)
{
    assert(!scheduler_locked && (id == WIFI_IOT_GPIO_IDX_7 || id == WIFI_IOT_GPIO_IDX_8));
    assert(direction == WIFI_IOT_GPIO_DIR_OUT);
    return 0;
}

unsigned int GpioSetOutputVal(WifiIotGpioIdx id, WifiIotGpioValue value)
{
    assert(!scheduler_locked && (id == WIFI_IOT_GPIO_IDX_7 || id == WIFI_IOT_GPIO_IDX_8));
    if (id == WIFI_IOT_GPIO_IDX_7) blue = value;
    else red = value;
    return 0;
}

int osDelay(uint32_t ticks)
{
    SproutSyncPotSnapshot current;
    assert(!scheduler_locked && ticks == 20U && blue == red);
    SproutSyncPotMonitorSnapshot(&current);
    assert(!scheduler_locked);
    assert(current.upright_ready == (iterations == 4U || iterations == 134U || iterations == 271U));

    if (iterations <= 4U) {
        assert(blue == WIFI_IOT_GPIO_VALUE0 && current.result == SPROUTSYNC_MPU6050_OK);
        assert(current.state == (iterations == 4U ? SPROUTSYNC_POT_TILT_UPRIGHT : SPROUTSYNC_POT_TILT_UNKNOWN));
    } else if (iterations < 260U) {
        assert(blue == WIFI_IOT_GPIO_VALUE0 && current.state == SPROUTSYNC_POT_TILT_UPRIGHT);
    } else if (iterations == 260U) {
        assert(blue == WIFI_IOT_GPIO_VALUE1 && current.state == SPROUTSYNC_POT_TILT_TIPPED);
        assert(current.confirmed_pose.roll_deg == 47.5f);
    } else if (iterations >= 261U && iterations <= 265U) {
        assert(last_imu_read == 261U && current.state == SPROUTSYNC_POT_TILT_TIPPED);
        assert(current.result == SPROUTSYNC_MPU6050_I2C_ERROR);
        if (iterations == 262U) assert(blue == WIFI_IOT_GPIO_VALUE0);
        if (iterations == 264U) assert(blue == WIFI_IOT_GPIO_VALUE1);
    } else if (iterations == 266U) {
        assert(last_imu_read == 266U && current.result == SPROUTSYNC_MPU6050_OK);
        assert(current.state == SPROUTSYNC_POT_TILT_TIPPED);
    } else if (iterations >= 267U && iterations <= 270U) {
        assert(current.state == SPROUTSYNC_POT_TILT_TIPPED);
    } else if (iterations == 271U) {
        assert(blue == WIFI_IOT_GPIO_VALUE0 && current.state == SPROUTSYNC_POT_TILT_UPRIGHT);
        assert(current.result == SPROUTSYNC_MPU6050_OK && current.confirmed_pose.roll_deg == 100.2f);
        longjmp(finish_task, 1);
    }
    ++iterations;
    now_tick += ticks;
    return 0;
}

int main(void)
{
    SproutSyncPotSnapshot current;
    assert(SproutSyncPotMonitorStart() == 0 && task != NULL);
    if (setjmp(finish_task) == 0) {
        task(NULL);
        assert(0 && "The monitor task must keep sampling");
    }
    SproutSyncPotMonitorSnapshot(&current);
    assert(current.result == SPROUTSYNC_MPU6050_OK);
    now_tick += 200U;
    SproutSyncPotMonitorSnapshot(&current);
    assert(current.result == SPROUTSYNC_MPU6050_INIT_ERROR && current.state == SPROUTSYNC_POT_TILT_UPRIGHT);
    assert(!current.upright_ready);
    puts("PASS C pot monitor: silent brief tilt, paired LEDs after 25 s, offline fault and recovery");
    return 0;
}
