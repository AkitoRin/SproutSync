/**
 * @file test_sht30.c
 * @brief 主机 I2C 替身测试：验证可选 E53_IA1 SHT30 默认禁用、CRC-8 校验及总线异常回调。
 */
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

#define SPROUTSYNC_AIR_SHT30_ENABLED sht30_cfg_enabled
static int sht30_cfg_enabled = 0;

#include "../../applications/SproutSync/boards/e53_ia1/sproutsync_sht30.c"

static I2CResetFunc bus_reset_cb;
static uint8_t frame_reply[6];
static int write_fail, read_fail, hidden_bus_fault;

unsigned int GpioInit(void) { return WIFI_IOT_SUCCESS; }
unsigned int IoSetFunc(WifiIotIoName id, unsigned char val)
{
    assert((id == WIFI_IOT_IO_NAME_GPIO_0 && val == WIFI_IOT_IO_FUNC_GPIO_0_I2C1_SDA) ||
        (id == WIFI_IOT_IO_NAME_GPIO_1 && val == WIFI_IOT_IO_FUNC_GPIO_1_I2C1_SCL));
    return WIFI_IOT_SUCCESS;
}
unsigned int I2cInit(WifiIotI2cIdx id, unsigned int baudrate)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && baudrate == 400000U);
    return WIFI_IOT_SUCCESS;
}
unsigned int I2cSetBaudrate(WifiIotI2cIdx id, unsigned int baudrate)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && baudrate == 400000U);
    return WIFI_IOT_SUCCESS;
}
void I2cRegisterResetBusFunc(WifiIotI2cIdx id, WifiIotI2cFunc callbacks)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && callbacks.resetFunc != NULL);
    bus_reset_cb = callbacks.resetFunc;
}
unsigned int I2cWrite(WifiIotI2cIdx id, unsigned short deviceAddr, const WifiIotI2cData *i2cData)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && deviceAddr == (0x44U << 1));
    assert(i2cData->sendLen == 2U && i2cData->sendBuf[0] == 0x22U && i2cData->sendBuf[1] == 0x36U);
    return write_fail ? 1U : WIFI_IOT_SUCCESS;
}
unsigned int I2cWriteread(WifiIotI2cIdx id, unsigned short deviceAddr, const WifiIotI2cData *i2cData)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && deviceAddr == (0x44U << 1));
    assert(i2cData->sendLen == 2U && i2cData->sendBuf[0] == 0xe0U && i2cData->sendBuf[1] == 0x00U);
    assert(i2cData->receiveLen == 6U);
    if (read_fail) return 1U;
    memcpy(i2cData->receiveBuf, frame_reply, 6U);
    if (hidden_bus_fault && bus_reset_cb != NULL) bus_reset_cb();
    return WIFI_IOT_SUCCESS;
}

static void SetReply(uint16_t raw_t, uint16_t raw_rh)
{
    frame_reply[0] = (uint8_t)(raw_t >> 8U);
    frame_reply[1] = (uint8_t)(raw_t & 0xffU);
    frame_reply[2] = ComputeCrc8(&frame_reply[0], 2U);
    frame_reply[3] = (uint8_t)(raw_rh >> 8U);
    frame_reply[4] = (uint8_t)(raw_rh & 0xffU);
    frame_reply[5] = ComputeCrc8(&frame_reply[3], 2U);
}

int main(void)
{
    SproutSyncAirSample sample;

    /* 默认关闭（E53_SC1）：不访问 0x44，返回 not_installed。 */
    sht30_cfg_enabled = 0;
    assert(SproutSyncSht30Init() == 0);
    assert(SproutSyncSht30Read(&sample) == SPROUTSYNC_AIR_NOT_INSTALLED);
    assert(strcmp(SproutSyncAirQualityName(sample.status), "not_installed") == 0);

    /* 启用后（E53_IA1）：约 25.0°C, 60.0% RH 正常读取与 CRC 校验。 */
    sht30_cfg_enabled = 1;
    assert(SproutSyncSht30Init() == 0);
    SetReply(26216U, 39321U);
    assert(SproutSyncSht30Read(&sample) == SPROUTSYNC_AIR_OK);
    assert(fabsf(sample.temperature_c - 25.0f) <= 0.2f);
    assert(fabsf(sample.humidity_pct - 60.0f) <= 0.2f);
    assert(strcmp(SproutSyncAirQualityName(sample.status), "ok") == 0);

    /* CRC 损坏或隐藏 I2C 错误回调 -> invalid。 */
    frame_reply[5] ^= 0x01U;
    assert(SproutSyncSht30Read(&sample) == SPROUTSYNC_AIR_INVALID);
    SetReply(26216U, 39321U);
    hidden_bus_fault = 1;
    assert(SproutSyncSht30Read(&sample) == SPROUTSYNC_AIR_INVALID);
    hidden_bus_fault = 0;
    assert(SproutSyncSht30Read(&sample) == SPROUTSYNC_AIR_OK);

    puts("PASS SHT30: disabled default, periodic read, CRC-8 verification, hidden bus fault recovery");
    return 0;
}
