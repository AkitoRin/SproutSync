/**
 * @file sproutsync_bh1750.c
 * @brief 基于 SDK C3 传感器示例实现的最小 BH1750 适配器。
 *
 * 传感器返回 16 位高分辨率原始值。协议发布换算后的浮点 lux 值；I2C
 * 失败时将该值标记为无效。
 */
#include <stdint.h>
#include <stdio.h>
#include <unistd.h>

#include "wifiiot_gpio.h"
#include "wifiiot_gpio_ex.h"
#include "wifiiot_i2c.h"
#include "wifiiot_i2c_ex.h"

#include "sproutsync_bh1750.h"

#define SPROUTSYNC_BH1750_ADDRESS 0x23
#define SPROUTSYNC_BH1750_I2C WIFI_IOT_I2C_IDX_1

/** 通过选定的 I2C 总线发送一个 BH1750 命令字节。 */
static int WriteCommand(uint8_t command)
{
    WifiIotI2cData data = {0};
    data.sendBuf = &command;
    data.sendLen = 1;
    return (I2cWrite(
        SPROUTSYNC_BH1750_I2C,
        (SPROUTSYNC_BH1750_ADDRESS << 1) | 0x00,
        &data) == 0) ? 0 : -1;
}

/**
 * 将 GPIO0/1 配置为 I2C1，并唤醒传感器。
 *
 * @return 总线初始化和上电命令都成功时返回 0。
 */
int SproutSyncBh1750Init(void)
{
    IoSetFunc(WIFI_IOT_IO_NAME_GPIO_0, WIFI_IOT_IO_FUNC_GPIO_0_I2C1_SDA);
    IoSetFunc(WIFI_IOT_IO_NAME_GPIO_1, WIFI_IOT_IO_FUNC_GPIO_1_I2C1_SCL);

    if (I2cInit(SPROUTSYNC_BH1750_I2C, 400000) != 0) {
        printf("[SproutSync][BH1750] I2cInit failed\r\n");
        return -1;
    }
    if (I2cSetBaudrate(SPROUTSYNC_BH1750_I2C, 400000) != 0) {
        printf("[SproutSync][BH1750] I2cSetBaudrate failed\r\n");
        return -1;
    }
    if (WriteCommand(0x01) != 0) {
        printf("[SproutSync][BH1750] power-on failed\r\n");
        return -1;
    }
    return 0;
}

/**
 * 触发一次 180 ms 的高分辨率 BH1750 测量，并将 raw / 1.2 换算为 lux。
 *
 * @param[out] lux_out 换算结果的输出地址。
 * @return I2C 事务完整成功时返回 0；参数无效或总线错误时返回 -1。
 */
int SproutSyncBh1750Read(float *lux_out)
{
    WifiIotI2cData data = {0};
    uint8_t receive[2] = {0};
    int raw;

    if (lux_out == NULL || WriteCommand(0x10) != 0) {
        return -1;
    }

    usleep(180000);
    data.receiveBuf = receive;
    data.receiveLen = sizeof(receive);
    if (I2cRead(
        SPROUTSYNC_BH1750_I2C,
        (SPROUTSYNC_BH1750_ADDRESS << 1) | 0x01,
        &data) != 0) {
        return -1;
    }

    raw = ((int)receive[0] << 8) | receive[1];
    *lux_out = (float)raw / 1.2f;
    return 0;
}
