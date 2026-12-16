/**
 * @file sproutsync_soil_adc.h
 * @brief A 节点外接电容式土壤湿度传感器（如 HW-390 V2.0）ADC 采集与两点标定。
 *
 * 默认使用 BearPi-HM Nano 的 IO11（GPIO_11 / WIFI_IOT_ADC_CHANNEL_5），3.3V 供电。
 * 未填入实测干/湿两点标定前保持 calibrating，仅输出真实 soilRaw，不伪造百分比。
 */
#ifndef SPROUTSYNC_SOIL_ADC_H
#define SPROUTSYNC_SOIL_ADC_H

#include <stdint.h>

typedef enum {
    SPROUTSYNC_SOIL_NOT_INSTALLED = 0,
    SPROUTSYNC_SOIL_OK,
    SPROUTSYNC_SOIL_CALIBRATING,
    SPROUTSYNC_SOIL_INVALID
} SproutSyncSoilStatus;

typedef struct {
    SproutSyncSoilStatus status;
    uint16_t raw;
    float voltage_v;
    float moisture_pct;
} SproutSyncSoilSample;

int SproutSyncSoilAdcInit(void);
SproutSyncSoilStatus SproutSyncSoilAdcRead(SproutSyncSoilSample *sample);
const char *SproutSyncSoilQualityName(SproutSyncSoilStatus status);

#endif
