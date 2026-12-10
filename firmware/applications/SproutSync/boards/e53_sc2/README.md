# E53_SC2 / MPU6050

`sproutsync_mpu6050.c/.h` 基于固定 SDK 的 `C4_e53_sc2_axis` 官方示例，使用 I2C1、GPIO0/1 和 MPU6050 地址 `0x68`。它只返回原始三轴加速度与静态倾角估计，不操作 E53_SC2 的指示灯。

I2C 使用 100 kHz。在固定 SDK 中，组合写读可能把总线错误返回为成功，因此驱动同时检查 I2C 异常回调。初始化会回读电源模式、加速度轴待机位和量程。倾角值反映芯片姿态，盖子状态需要由 C 节点根据安装方向和校准结果判断。

串口的 `reason=init` 或 `reason=i2c` 可结合上一行寄存器地址与错误码检查。遇到 `reason=accel_range` 或 `reason=accel_saturated` 时，`raw=x,y,z` 是读取的原始计数，下一轮继续采样。选择的 ±2g 量程下，静置时三轴合成模长应接近 16384。

SDK 的 `applications/SproutSync/config/sproutsync_private_config_c_imu.h` 可配置本块板的 Z 轴零点偏移。取正反面水平静置时两组 Z 轴均值的中点，取整后写入 `#define SPROUTSYNC_MPU6050_Z_BIAS_COUNTS (<整数>)`。驱动保留 `raw`，对质量检查和倾角计算使用减去偏移后的 Z 轴值。默认偏移为 0，串口启动时打印实际配置的 `z_bias`。
