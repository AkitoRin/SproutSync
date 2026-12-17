/**
 * @file sproutsync_mpu6050.h
 * @brief E53_SC2 的 MPU6050 读取接口；只采集，不操作板载灯或执行器。
 */
#ifndef SPROUTSYNC_MPU6050_H
#define SPROUTSYNC_MPU6050_H

#include <stdint.h>

typedef struct {
    int16_t accel[3];
    float pitch_deg;
    float roll_deg;
} SproutSyncMpu6050Sample;

/** 区分通信故障和采样质量，便于选择恢复方式。 */
typedef enum {
    SPROUTSYNC_MPU6050_OK = 0,
    SPROUTSYNC_MPU6050_INIT_ERROR,
    SPROUTSYNC_MPU6050_I2C_ERROR,
    SPROUTSYNC_MPU6050_ACCEL_RANGE,
    SPROUTSYNC_MPU6050_ACCEL_SATURATED,
    SPROUTSYNC_MPU6050_ANGLE_ERROR,
    SPROUTSYNC_MPU6050_BAD_ARGUMENT
} SproutSyncMpu6050Result;

/** 初始化 I2C1、核对芯片身份并设置 ±2g 量程；成功返回 0，错误返回 -1。 */
int SproutSyncMpu6050Init(void);

/**
 * 读取一帧三轴加速度并估计静态倾角。
 *
 * 如果上次初始化或 I2C 读取失败，本次最多重新初始化一次。
 *
 * @param[out] sample 完整读到的原始加速度保留供诊断；仅在返回 OK 时角度有效。
 * @return 成功时返回 OK，否则返回对应的通信错误或样本质量原因。
 */
SproutSyncMpu6050Result SproutSyncMpu6050Read(SproutSyncMpu6050Sample *sample);

/**
 * 按芯片原生 XYZ 轴计算倾角，不代表安装后的开盖/合盖状态。
 *
 * @param accel ±2g 量程下的三轴有符号原始数值，1g 对应 16384。
 * @param[out] pitch_deg 俯仰角，单位为度。
 * @param[out] roll_deg 横滚角，单位为度。
 * @return 参数有效、模长在 0.75g～1.25g、未饱和且角度有限时返回 OK。
 * 模长检查与倾角估计应用本机配置的 Z 轴偏移。实际安装仍需验证姿态与盖子状态的对应关系。
 */
SproutSyncMpu6050Result SproutSyncMpu6050EstimateTilt(
    const int16_t accel[3], float *pitch_deg, float *roll_deg);
/** Dot product with an upright unit vector, using the same corrected axes as the angles.
 * Pass a valid sensor reading. A degenerate acceleration returns -2.
 */
double SproutSyncMpu6050GravityCosine(const int16_t accel[3], const double upright[3]);
#endif
