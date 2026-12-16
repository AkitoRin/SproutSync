/**
 * @file sproutsync_sht30.c
 * @brief E53_IA1 SHT30（I2C1, 0x44）周期采集与 CRC-8 校验。
 */
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "wifiiot_errno.h"
#include "wifiiot_gpio.h"
#include "wifiiot_gpio_ex.h"
#include "wifiiot_i2c.h"
#include "wifiiot_i2c_ex.h"

#include "sproutsync_private_config.h"
#include "sproutsync_sht30.h"

#ifndef SPROUTSYNC_AIR_SHT30_ENABLED
#define SPROUTSYNC_AIR_SHT30_ENABLED 0
#endif

#define SHT30_ADDRESS (0x44U << 1)
#define SHT30_BUS WIFI_IOT_I2C_IDX_1
#define SHT30_BUS_HZ 400000U

static int sht30_ready;
static int sht30_transfer_failed;

static void MarkSht30TransferFailed(void)
{
    sht30_transfer_failed = 1;
}

static uint8_t ComputeCrc8(const uint8_t *bytes, size_t length)
{
    uint8_t crc = 0xffU;
    for (size_t i = 0U; i < length; ++i) {
        crc ^= bytes[i];
        for (unsigned int bit = 0U; bit < 8U; ++bit) {
            if ((crc & 0x80U) != 0U) {
                crc = (uint8_t)((crc << 1U) ^ 0x31U);
            } else {
                crc = (uint8_t)(crc << 1U);
            }
        }
    }
    return crc;
}

int SproutSyncSht30Init(void)
{
    uint8_t periodic_cmd[2] = {0x22U, 0x36U};
    WifiIotI2cData data = {0};
    WifiIotI2cFunc callbacks = {0};

    if (!SPROUTSYNC_AIR_SHT30_ENABLED) {
        sht30_ready = 0;
        return 0;
    }

    if (GpioInit() != WIFI_IOT_SUCCESS ||
        IoSetFunc(WIFI_IOT_IO_NAME_GPIO_0, WIFI_IOT_IO_FUNC_GPIO_0_I2C1_SDA) != WIFI_IOT_SUCCESS ||
        IoSetFunc(WIFI_IOT_IO_NAME_GPIO_1, WIFI_IOT_IO_FUNC_GPIO_1_I2C1_SCL) != WIFI_IOT_SUCCESS ||
        I2cInit(SHT30_BUS, SHT30_BUS_HZ) != WIFI_IOT_SUCCESS ||
        I2cSetBaudrate(SHT30_BUS, SHT30_BUS_HZ) != WIFI_IOT_SUCCESS) {
        sht30_ready = 0;
        return -1;
    }

    callbacks.resetFunc = MarkSht30TransferFailed;
    I2cRegisterResetBusFunc(SHT30_BUS, callbacks);

    sht30_transfer_failed = 0;
    data.sendBuf = periodic_cmd;
    data.sendLen = sizeof(periodic_cmd);
    if (I2cWrite(SHT30_BUS, SHT30_ADDRESS, &data) != WIFI_IOT_SUCCESS || sht30_transfer_failed) {
        sht30_ready = 0;
        return -1;
    }

    sht30_ready = 1;
    return 0;
}

SproutSyncAirStatus SproutSyncSht30Read(SproutSyncAirSample *sample)
{
    uint8_t fetch_cmd[2] = {0xe0U, 0x00U};
    uint8_t buffer[6] = {0};
    WifiIotI2cData data = {0};
    uint16_t raw_temp;
    uint16_t raw_rh;
    float temp_c;
    float rh_pct;

    if (sample == NULL) {
        return SPROUTSYNC_AIR_INVALID;
    }
    (void)memset(sample, 0, sizeof(*sample));

    if (!SPROUTSYNC_AIR_SHT30_ENABLED) {
        sample->status = SPROUTSYNC_AIR_NOT_INSTALLED;
        return sample->status;
    }

    if (!sht30_ready && SproutSyncSht30Init() != 0) {
        sample->status = SPROUTSYNC_AIR_INVALID;
        return sample->status;
    }

    sht30_transfer_failed = 0;
    data.sendBuf = fetch_cmd;
    data.sendLen = sizeof(fetch_cmd);
    data.receiveBuf = buffer;
    data.receiveLen = sizeof(buffer);
    if (I2cWriteread(SHT30_BUS, SHT30_ADDRESS, &data) != WIFI_IOT_SUCCESS || sht30_transfer_failed) {
        sht30_ready = 0;
        sample->status = SPROUTSYNC_AIR_INVALID;
        return sample->status;
    }

    if (ComputeCrc8(&buffer[0], 2U) != buffer[2] ||
        ComputeCrc8(&buffer[3], 2U) != buffer[5]) {
        sample->status = SPROUTSYNC_AIR_INVALID;
        return sample->status;
    }

    raw_temp = (uint16_t)(((uint16_t)buffer[0] << 8U) | buffer[1]);
    raw_rh = (uint16_t)(((uint16_t)buffer[3] << 8U) | buffer[4]);
    raw_temp = (uint16_t)(raw_temp & ~0x0003U);
    raw_rh = (uint16_t)(raw_rh & ~0x0003U);

    temp_c = -45.0f + (175.0f * (float)raw_temp) / 65535.0f;
    rh_pct = (100.0f * (float)raw_rh) / 65535.0f;
    if (!isfinite(temp_c) || !isfinite(rh_pct) || temp_c < -40.0f || temp_c > 85.0f ||
        rh_pct < -2.0f || rh_pct > 105.0f) {
        sample->status = SPROUTSYNC_AIR_INVALID;
        return sample->status;
    }
    if (rh_pct < 0.0f) {
        rh_pct = 0.0f;
    } else if (rh_pct > 100.0f) {
        rh_pct = 100.0f;
    }

    sample->temperature_c = (float)((int)(temp_c >= 0.0f ? (temp_c * 10.0f + 0.5f) : (temp_c * 10.0f - 0.5f))) / 10.0f;
    sample->humidity_pct = (float)((int)(rh_pct * 10.0f + 0.5f)) / 10.0f;
    sample->status = SPROUTSYNC_AIR_OK;
    return sample->status;
}

const char *SproutSyncAirQualityName(SproutSyncAirStatus status)
{
    switch (status) {
        case SPROUTSYNC_AIR_OK:
            return "ok";
        case SPROUTSYNC_AIR_NOT_INSTALLED:
            return "not_installed";
        default:
            return "invalid";
    }
}
