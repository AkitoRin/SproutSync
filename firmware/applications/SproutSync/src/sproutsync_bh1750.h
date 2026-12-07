/**
 * @file sproutsync_bh1750.h
 * @brief 使用 I2C1 的 BH1750 照度传感器适配器。
 */
#ifndef SPROUTSYNC_BH1750_H
#define SPROUTSYNC_BH1750_H

/**
 * 配置开发板引脚并唤醒 BH1750。
 *
 * @return 成功返回 0；I2C 总线或传感器命令失败返回 -1。
 */
int SproutSyncBh1750Init(void);

/**
 * 触发一次高分辨率 BH1750 测量并读取结果。
 *
 * @param[out] lux_out 照度输出，单位为 lux；只有返回 0 时才有效。
 * @return 读取到有效的两个字节时返回 0；参数无效或 I2C 失败时返回 -1。
 */
int SproutSyncBh1750Read(float *lux_out);

#endif
