/**
 * @file sproutsync_mpu6050.c
 * @brief 使用固定 SDK C4_e53_sc2_axis 的 I2C 接口读取 E53_SC2。
 *
 * 接口依据：I2C1、GPIO0/1、7 位地址 0x68，SDK API 接收左移一位的地址。
 * 由 C 节点采样任务独占总线。通过 SDK 异常回调补足写读接口的错误返回。
 */
#include <math.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

#include "wifiiot_gpio.h"
#include "wifiiot_gpio_ex.h"
#include "wifiiot_i2c.h"
#include "wifiiot_i2c_ex.h"
#include "sproutsync_mpu6050.h"

#ifdef __has_include
#if __has_include("sproutsync_private_config_c_imu.h")
#include "sproutsync_private_config_c_imu.h"
#endif
#endif

/* 每块扩展板可配置自己的 Z 轴零点，默认沿用芯片原始值。 */
#ifndef SPROUTSYNC_MPU6050_Z_BIAS_COUNTS
#define SPROUTSYNC_MPU6050_Z_BIAS_COUNTS 0
#endif
#if SPROUTSYNC_MPU6050_Z_BIAS_COUNTS < INT16_MIN || SPROUTSYNC_MPU6050_Z_BIAS_COUNTS > INT16_MAX
#error "MPU6050 Z bias must fit in int16_t"
#endif

#define MPU_ADDRESS (0x68U << 1)
#define MPU_BUS WIFI_IOT_I2C_IDX_1
#define MPU_BUS_HZ 100000U
#define MPU_ACCEL_CONFIG 0x1cU
#define MPU_ACCEL_OUT 0x3bU
#define MPU_POWER_1 0x6bU
#define MPU_POWER_2 0x6cU
#define MPU_WHO_AM_I 0x75U
#define MPU_COUNTS_PER_G 16384

static int gpio_ready;
static int bus_ready;
static int sensor_ready;
static int transfer_failed;

/**
 * 固定 SDK 的 hi_i2c_writeread 可能只返回信号量操作结果。
 * 底层在同一个调用中触发此回调，保证实际传输失败也会被上层感知。
 */
static void MarkTransferFailed(void)
{
    transfer_failed = 1;
}

/** 将寄存器地址及数值合并成一个有界 I2C 写事务。 */
static int WriteRegister(unsigned char reg, unsigned char value)
{
    unsigned char buffer[2] = {reg, value};
    WifiIotI2cData transfer = {0};
    unsigned int rc;
    transfer.sendBuf = buffer;
    transfer.sendLen = sizeof(buffer);
    rc = I2cWrite(MPU_BUS, MPU_ADDRESS, &transfer);
    if (rc == 0U) return 0;
    printf("[SproutSync][MPU6050] write reg=0x%02x rc=0x%08x\r\n", (unsigned int)reg, rc);
    return -1;
}

/** 一次连续读取取得同一采样时刻的数据，同时检查 SDK 返回值与异常回调。 */
static int ReadRegisters(unsigned char reg, unsigned char *output, unsigned int length)
{
    WifiIotI2cData transfer = {0};
    unsigned int rc;
    transfer.sendBuf = &reg;
    transfer.sendLen = 1U;
    transfer.receiveBuf = output;
    transfer.receiveLen = length;
    transfer_failed = 0;
    rc = I2cWriteread(MPU_BUS, MPU_ADDRESS, &transfer);
    if (rc == 0U && !transfer_failed) return 0;
    printf("[SproutSync][MPU6050] read reg=0x%02x len=%u rc=0x%08x bus_fault=%d\r\n",
        (unsigned int)reg, length, rc, transfer_failed);
    return -1;
}

/** 回读寄存器并检查有效位，串口记录不符合预期的寄存器地址和值。 */
static int CheckRegister(unsigned char reg, unsigned char mask, unsigned char expected)
{
    unsigned char value = 0xffU;
    if (ReadRegisters(reg, &value, 1U) != 0) return -1;
    if ((value & mask) == expected) return 0;
    printf("[SproutSync][MPU6050] reg=0x%02x got=0x%02x expected=0x%02x mask=0x%02x\r\n",
        (unsigned int)reg, (unsigned int)value, (unsigned int)expected, (unsigned int)mask);
    return -1;
}

int SproutSyncMpu6050Init(void)
{
    sensor_ready = 0;
    if (!bus_ready) {
        WifiIotI2cFunc callbacks = {.resetFunc = MarkTransferFailed};
        /* GPIO is shared with the SC2 LEDs and initialized once. */
        if (!gpio_ready) {
            if (GpioInit() != 0U) {
                printf("[SproutSync][MPU6050] GPIO setup failed\r\n");
                return -1;
            }
            gpio_ready = 1;
        }
        if (IoSetFunc(WIFI_IOT_IO_NAME_GPIO_0, WIFI_IOT_IO_FUNC_GPIO_0_I2C1_SDA) != 0U ||
            IoSetFunc(WIFI_IOT_IO_NAME_GPIO_1, WIFI_IOT_IO_FUNC_GPIO_1_I2C1_SCL) != 0U ||
            I2cInit(MPU_BUS, MPU_BUS_HZ) != 0U ||
            I2cSetBaudrate(MPU_BUS, MPU_BUS_HZ) != 0U) {
            printf("[SproutSync][MPU6050] I2C1 setup failed\r\n");
            return -1;
        }
        I2cRegisterResetBusFunc(MPU_BUS, callbacks);
        bus_ready = 1;
    }
    if (CheckRegister(MPU_WHO_AM_I, 0xffU, 0x68U) != 0 ||
        WriteRegister(MPU_POWER_1, 0x80U) != 0) return -1;
    usleep(100000);
    /* 沿用 C4 的内部时钟唤醒方式，显式解除三轴待机。 */
    if (WriteRegister(MPU_POWER_1, 0x00U) != 0 || WriteRegister(MPU_POWER_2, 0x00U) != 0 ||
        WriteRegister(0x38U, 0x00U) != 0 ||
        WriteRegister(0x23U, 0x00U) != 0 || WriteRegister(0x6aU, 0x00U) != 0 ||
        WriteRegister(0x1aU, 0x03U) != 0 || WriteRegister(0x19U, 0x09U) != 0 ||
        WriteRegister(MPU_ACCEL_CONFIG, 0x00U) != 0) return -1;
    usleep(100000);
    /* 核对复位/睡眠/周期模式与时钟、加速度轴待机、量程与自检位。 */
    if (CheckRegister(MPU_POWER_1, 0xe7U, 0x00U) != 0 ||
        CheckRegister(MPU_POWER_2, 0x38U, 0x00U) != 0 ||
        CheckRegister(MPU_ACCEL_CONFIG, 0xf8U, 0x00U) != 0) return -1;
    sensor_ready = 1;
    printf("[SproutSync][MPU6050] calibration z_bias=%d counts\r\n",
        (int)SPROUTSYNC_MPU6050_Z_BIAS_COUNTS);
    return 0;
}

/**
 * 为有限的重力分量计算四象限角。
 *
 * 固定 SDK 的 libm_flash 只导出 double 版 atan/sqrt，未导出 atan2(f)。
 * 这里用 SDK 的 atan 配合轴向/象限分支，避免引入另一套数学运行库。
 * 两分量均为零时返回 0；此时该轴角度不可观测，不据此判定盖子状态。
 */
static double TiltAngle(double y, double x)
{
    const double pi = 3.14159265358979323846;
    if (x > 0.0) return atan(y / x);
    if (x < 0.0) return atan(y / x) + (y >= 0.0 ? pi : -pi);
    if (y > 0.0) return pi / 2.0;
    if (y < 0.0) return -pi / 2.0;
    return 0.0;
}

static SproutSyncMpu6050Result EstimateTiltWithZBias(
    const int16_t accel[3], int16_t z_bias, float *pitch_deg, float *roll_deg)
{
    int64_t x, y, z, norm_squared;
    const int64_t min_norm = MPU_COUNTS_PER_G * 3 / 4;
    const int64_t max_norm = MPU_COUNTS_PER_G * 5 / 4;
    const double degrees = 57.29577951308232;
    if (accel == NULL || pitch_deg == NULL || roll_deg == NULL) return SPROUTSYNC_MPU6050_BAD_ARGUMENT;
    *pitch_deg = *roll_deg = 0.0f;
    for (unsigned int i = 0; i < 3U; ++i) {
        if (accel[i] >= 32760 || accel[i] <= -32760) return SPROUTSYNC_MPU6050_ACCEL_SATURATED;
    }
    x = accel[0];
    y = accel[1];
    /* 先检查原始样本饱和，再用修正后的分量筛选质量和估计倾角。 */
    z = (int64_t)accel[2] - z_bias;
    /* 直接比较原始计数的平方，避免模长检查依赖目标库的浮点开方。 */
    norm_squared = x * x + y * y + z * z;
    if (norm_squared < min_norm * min_norm || norm_squared > max_norm * max_norm) {
        return SPROUTSYNC_MPU6050_ACCEL_RANGE;
    }
    float pitch = (float)(TiltAngle(-(double)x, sqrt((double)(y * y + z * z))) * degrees);
    float roll = (float)(TiltAngle((double)y, (double)z) * degrees);
    if (!isfinite(pitch) || !isfinite(roll)) return SPROUTSYNC_MPU6050_ANGLE_ERROR;
    *pitch_deg = pitch;
    *roll_deg = roll;
    return SPROUTSYNC_MPU6050_OK;
}

SproutSyncMpu6050Result SproutSyncMpu6050EstimateTilt(
    const int16_t accel[3], float *pitch_deg, float *roll_deg)
{
    return EstimateTiltWithZBias(accel, SPROUTSYNC_MPU6050_Z_BIAS_COUNTS, pitch_deg, roll_deg);
}

static double GravityCosineWithZBias(const int16_t accel[3], const double upright[3], int16_t z_bias)
{
    double x = accel[0];
    double y = accel[1];
    double z = (double)accel[2] - z_bias;
    double norm = sqrt(x * x + y * y + z * z);
    double cosine;

    if (norm == 0.0) return -2.0;
    cosine = (x * upright[0] + y * upright[1] + z * upright[2]) / norm;
    if (cosine > 1.0) return 1.0;
    if (cosine < -1.0) return -1.0;
    return cosine;
}

double SproutSyncMpu6050GravityCosine(const int16_t accel[3], const double upright[3])
{
    return GravityCosineWithZBias(accel, upright, SPROUTSYNC_MPU6050_Z_BIAS_COUNTS);
}

SproutSyncMpu6050Result SproutSyncMpu6050Read(SproutSyncMpu6050Sample *sample)
{
    unsigned char bytes[6] = {0};
    if (sample == NULL) return SPROUTSYNC_MPU6050_BAD_ARGUMENT;
    (void)memset(sample, 0, sizeof(*sample));
    if (!sensor_ready && SproutSyncMpu6050Init() != 0) return SPROUTSYNC_MPU6050_INIT_ERROR;
    if (ReadRegisters(MPU_ACCEL_OUT, bytes, sizeof(bytes)) != 0) {
        sensor_ready = 0;
        return SPROUTSYNC_MPU6050_I2C_ERROR;
    }
    for (unsigned int i = 0; i < 3U; ++i) {
        unsigned int raw = ((unsigned int)bytes[2U * i] << 8) | bytes[2U * i + 1U];
        /* 先在 int 中做补码换算，避免依赖无符号到 int16_t 的实现定义行为。 */
        sample->accel[i] = (int16_t)(raw >= 32768U ? (int)raw - 65536 : (int)raw);
    }
    /* 越界样本只影响本轮数据质量，下一轮继续读，避免反复复位 MPU6050。 */
    return SproutSyncMpu6050EstimateTilt(sample->accel, &sample->pitch_deg, &sample->roll_deg);
}
