/**
 * @file sproutsync_soil_adc.c
 * @brief 基于固定 SDK wifiiot_adc 接口的电容式土壤湿度采样与两点标定。
 *
 * 关键硬件保护：GPIO_11 在 BearPi-HM Nano 上复用板载按键 F1，初始化必须显式
 * 关闭内部上下拉（WIFI_IOT_IO_PULL_NONE），防止上拉电阻拉偏模拟输出 AOUT。
 */
#include <math.h>
#include <stddef.h>
#include <string.h>

#include "wifiiot_adc.h"
#include "wifiiot_errno.h"
#include "wifiiot_gpio.h"
#include "wifiiot_gpio_ex.h"

#include "sproutsync_private_config.h"
#include "sproutsync_soil_adc.h"

#ifndef SPROUTSYNC_SOIL_ENABLED
#define SPROUTSYNC_SOIL_ENABLED 1
#endif

#ifndef SPROUTSYNC_SOIL_IO_PIN
#define SPROUTSYNC_SOIL_IO_PIN WIFI_IOT_IO_NAME_GPIO_11
#endif

#ifndef SPROUTSYNC_SOIL_ADC_CHANNEL
#define SPROUTSYNC_SOIL_ADC_CHANNEL WIFI_IOT_ADC_CHANNEL_5
#endif

#ifndef SPROUTSYNC_SOIL_CALIBRATED
#define SPROUTSYNC_SOIL_CALIBRATED 0
#endif

#ifndef SPROUTSYNC_SOIL_RAW_DRY
#define SPROUTSYNC_SOIL_RAW_DRY 0
#endif

#ifndef SPROUTSYNC_SOIL_RAW_WET
#define SPROUTSYNC_SOIL_RAW_WET 0
#endif

/*
 * Hi3861 内部 4 倍分压换算为 V = raw * 1.8 * 4 / 4096：
 * 3.3V 对应约 1877。下限 80 过滤对地短路或误按 F1 的 0 值，上限 2400 留有容差。
 */
#ifndef SPROUTSYNC_SOIL_RAW_MIN_VALID
#define SPROUTSYNC_SOIL_RAW_MIN_VALID 80U
#endif

#ifndef SPROUTSYNC_SOIL_RAW_MAX_VALID
#define SPROUTSYNC_SOIL_RAW_MAX_VALID 2400U
#endif

#ifndef SPROUTSYNC_SOIL_MIN_SPAN
#define SPROUTSYNC_SOIL_MIN_SPAN 100
#endif

#define SOIL_SAMPLE_BURST 5U
#define SOIL_MIN_VALID_BURST 3U
#define SOIL_ADC_MAX_CODE 4095U
#define SOIL_ADC_RST_CNT 0xffU

static int pin_ready;

static void SortSamples(uint16_t *values, size_t count)
{
    for (size_t i = 1U; i < count; ++i) {
        uint16_t current = values[i];
        size_t j = i;
        while (j > 0U && values[j - 1U] > current) {
            values[j] = values[j - 1U];
            --j;
        }
        values[j] = current;
    }
}

static int CalibrationValid(void)
{
    long dry = (long)SPROUTSYNC_SOIL_RAW_DRY;
    long wet = (long)SPROUTSYNC_SOIL_RAW_WET;
    if (!SPROUTSYNC_SOIL_CALIBRATED) {
        return 0;
    }
    if (wet < (long)SPROUTSYNC_SOIL_RAW_MIN_VALID ||
        dry > (long)SPROUTSYNC_SOIL_RAW_MAX_VALID ||
        dry > (long)SOIL_ADC_MAX_CODE) {
        return 0;
    }
    return dry > wet && (dry - wet) >= (long)SPROUTSYNC_SOIL_MIN_SPAN;
}

int SproutSyncSoilAdcInit(void)
{
    if (!SPROUTSYNC_SOIL_ENABLED) {
        pin_ready = 0;
        return 0;
    }
    if (GpioInit() != WIFI_IOT_SUCCESS) {
        pin_ready = 0;
        return -1;
    }
    if (IoSetPull((WifiIotIoName)SPROUTSYNC_SOIL_IO_PIN, WIFI_IOT_IO_PULL_NONE) != WIFI_IOT_SUCCESS) {
        pin_ready = 0;
        return -1;
    }
    pin_ready = 1;
    return 0;
}

SproutSyncSoilStatus SproutSyncSoilAdcRead(SproutSyncSoilSample *sample)
{
    uint16_t burst[SOIL_SAMPLE_BURST];
    size_t valid_count = 0U;
    uint16_t median;

    if (sample == NULL) {
        return SPROUTSYNC_SOIL_INVALID;
    }
    (void)memset(sample, 0, sizeof(*sample));

    if (!SPROUTSYNC_SOIL_ENABLED) {
        sample->status = SPROUTSYNC_SOIL_NOT_INSTALLED;
        return sample->status;
    }

    if (!pin_ready && SproutSyncSoilAdcInit() != 0) {
        sample->status = SPROUTSYNC_SOIL_INVALID;
        return sample->status;
    }

    for (size_t i = 0U; i < SOIL_SAMPLE_BURST; ++i) {
        unsigned short value = 0U;
        unsigned int rc = AdcRead(
            (WifiIotAdcChannelIndex)SPROUTSYNC_SOIL_ADC_CHANNEL,
            &value,
            WIFI_IOT_ADC_EQU_MODEL_8,
            WIFI_IOT_ADC_CUR_BAIS_DEFAULT,
            SOIL_ADC_RST_CNT);
        if (rc == WIFI_IOT_SUCCESS && value <= SOIL_ADC_MAX_CODE) {
            burst[valid_count++] = (uint16_t)value;
        }
    }

    if (valid_count < SOIL_MIN_VALID_BURST) {
        sample->status = SPROUTSYNC_SOIL_INVALID;
        return sample->status;
    }

    SortSamples(burst, valid_count);
    median = burst[valid_count / 2U];

    if (median < SPROUTSYNC_SOIL_RAW_MIN_VALID ||
        median > SPROUTSYNC_SOIL_RAW_MAX_VALID ||
        median > SOIL_ADC_MAX_CODE) {
        sample->status = SPROUTSYNC_SOIL_INVALID;
        return sample->status;
    }

    sample->raw = median;
    sample->voltage_v = ((float)median * 1.8f * 4.0f) / 4096.0f;

    if (!CalibrationValid()) {
        sample->status = SPROUTSYNC_SOIL_CALIBRATING;
        return sample->status;
    }

    {
        float dry = (float)SPROUTSYNC_SOIL_RAW_DRY;
        float wet = (float)SPROUTSYNC_SOIL_RAW_WET;
        float pct = ((dry - (float)median) * 100.0f) / (dry - wet);
        if (!isfinite(pct)) {
            sample->status = SPROUTSYNC_SOIL_INVALID;
            return sample->status;
        }
        if (pct < 0.0f) {
            pct = 0.0f;
        } else if (pct > 100.0f) {
            pct = 100.0f;
        }
        sample->moisture_pct = (float)((int)(pct * 10.0f + 0.5f)) / 10.0f;
        sample->status = SPROUTSYNC_SOIL_OK;
    }
    return sample->status;
}

const char *SproutSyncSoilQualityName(SproutSyncSoilStatus status)
{
    switch (status) {
        case SPROUTSYNC_SOIL_OK:
            return "ok";
        case SPROUTSYNC_SOIL_CALIBRATING:
            return "calibrating";
        case SPROUTSYNC_SOIL_NOT_INSTALLED:
            return "not_installed";
        default:
            return "invalid";
    }
}
