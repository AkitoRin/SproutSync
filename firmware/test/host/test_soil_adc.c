/**
 * @file test_soil_adc.c
 * @brief 主机 ADC 替身测试：验证 GPIO_11 关闭上拉、5 点中位数滤波、calibrating 与两点标定。
 */
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

#define SPROUTSYNC_SOIL_CALIBRATED soil_cfg_calibrated
#define SPROUTSYNC_SOIL_ENABLED soil_cfg_enabled
#define SPROUTSYNC_SOIL_RAW_DRY soil_cfg_dry
#define SPROUTSYNC_SOIL_RAW_WET soil_cfg_wet

static int soil_cfg_enabled = 1;
static int soil_cfg_calibrated = 0;
static int soil_cfg_dry = 0;
static int soil_cfg_wet = 0;

#include "../../applications/SproutSync/boards/soil_adc/sproutsync_soil_adc.c"

static int gpio_init_rc;
static int pull_rc;
static WifiIotIoName last_pull_pin = WIFI_IOT_IO_NAME_MAX;
static WifiIotIoPull last_pull_mode = WIFI_IOT_IO_PULL_MAX;
static unsigned short burst_values[5];
static unsigned int burst_rc[5];
static size_t adc_index;

unsigned int GpioInit(void)
{
    return (unsigned int)gpio_init_rc;
}

unsigned int IoSetPull(WifiIotIoName id, WifiIotIoPull val)
{
    last_pull_pin = id;
    last_pull_mode = val;
    return (unsigned int)pull_rc;
}

unsigned int AdcRead(WifiIotAdcChannelIndex channel, unsigned short *data,
    WifiIotAdcEquModelSel equModel, WifiIotAdcCurBais curBais, unsigned short rstCnt)
{
    size_t idx = adc_index < 5U ? adc_index++ : 4U;
    assert(channel == WIFI_IOT_ADC_CHANNEL_5);
    assert(equModel == WIFI_IOT_ADC_EQU_MODEL_8);
    assert(curBais == WIFI_IOT_ADC_CUR_BAIS_DEFAULT);
    assert(rstCnt == 0xffU);
    *data = burst_values[idx];
    return burst_rc[idx];
}

static void SetBurst(uint16_t a, uint16_t b, uint16_t c, uint16_t d, uint16_t e)
{
    burst_values[0] = a;
    burst_values[1] = b;
    burst_values[2] = c;
    burst_values[3] = d;
    burst_values[4] = e;
    for (size_t i = 0U; i < 5U; ++i) {
        burst_rc[i] = WIFI_IOT_SUCCESS;
    }
    adc_index = 0U;
}

int main(void)
{
    SproutSyncSoilSample sample;

    /* 1. 未安装模式：不初始化 GPIO、不访问 ADC。 */
    soil_cfg_enabled = 0;
    assert(SproutSyncSoilAdcInit() == 0);
    assert(last_pull_pin == WIFI_IOT_IO_NAME_MAX);
    assert(SproutSyncSoilAdcRead(&sample) == SPROUTSYNC_SOIL_NOT_INSTALLED);
    assert(strcmp(SproutSyncSoilQualityName(sample.status), "not_installed") == 0);

    /* 2. 启用后必须显式关闭 GPIO_11 上拉电阻（防 F1 按键上拉干扰）。 */
    soil_cfg_enabled = 1;
    soil_cfg_calibrated = 0;
    assert(SproutSyncSoilAdcInit() == 0);
    assert(last_pull_pin == WIFI_IOT_IO_NAME_GPIO_11);
    assert(last_pull_mode == WIFI_IOT_IO_PULL_NONE);

    /* 3. 未标定模式：5 次采样中位数滤波抑制单次尖峰，上报真实 raw 且状态为 calibrating。 */
    SetBurst(2390U, 1420U, 85U, 1410U, 1430U);
    assert(SproutSyncSoilAdcRead(&sample) == SPROUTSYNC_SOIL_CALIBRATING);
    assert(sample.raw == 1420U);
    assert(fabsf(sample.voltage_v - (1420.0f * 7.2f / 4096.0f)) < 0.001f);
    assert(sample.moisture_pct == 0.0f);
    assert(strcmp(SproutSyncSoilQualityName(sample.status), "calibrating") == 0);

    /* 4. 写入实测干/湿两点标定（干=1650, 湿=850）：中点 1250 -> 50.0%，越界钳位 [0,100]。 */
    soil_cfg_calibrated = 1;
    soil_cfg_dry = 1650;
    soil_cfg_wet = 850;
    SetBurst(1250U, 1252U, 1248U, 1250U, 1251U);
    assert(SproutSyncSoilAdcRead(&sample) == SPROUTSYNC_SOIL_OK);
    assert(sample.raw == 1250U);
    assert(fabsf(sample.moisture_pct - 50.0f) < 0.01f);
    assert(strcmp(SproutSyncSoilQualityName(sample.status), "ok") == 0);

    SetBurst(1720U, 1720U, 1720U, 1720U, 1720U); /* 比标定干端更干 -> 钳位 0% */
    assert(SproutSyncSoilAdcRead(&sample) == SPROUTSYNC_SOIL_OK);
    assert(sample.moisture_pct == 0.0f);

    SetBurst(780U, 780U, 780U, 780U, 780U); /* 比标定湿端更湿 -> 钳位 100% */
    assert(SproutSyncSoilAdcRead(&sample) == SPROUTSYNC_SOIL_OK);
    assert(sample.moisture_pct == 100.0f);

    /* 5. 对地短路/误按 F1（raw=0）或超上限（raw=3000）或连续读取失败 -> invalid。 */
    SetBurst(0U, 2U, 1U, 0U, 3U);
    assert(SproutSyncSoilAdcRead(&sample) == SPROUTSYNC_SOIL_INVALID);
    SetBurst(3000U, 3000U, 3000U, 3000U, 3000U);
    assert(SproutSyncSoilAdcRead(&sample) == SPROUTSYNC_SOIL_INVALID);
    SetBurst(1200U, 1200U, 1200U, 1200U, 1200U);
    burst_rc[0] = burst_rc[1] = burst_rc[2] = 1U;
    assert(SproutSyncSoilAdcRead(&sample) == SPROUTSYNC_SOIL_INVALID);
    assert(SproutSyncSoilAdcRead(NULL) == SPROUTSYNC_SOIL_INVALID);

    puts("PASS soil ADC: GPIO_11 pull-none, median filter, calibrating raw, 2-point calibration, bounds");
    return 0;
}
