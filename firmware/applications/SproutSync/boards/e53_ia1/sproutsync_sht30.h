/**
 * @file sproutsync_sht30.h
 * @brief A 节点可选 E53_IA1（SHT30 空气温湿度）适配器。
 *
 * 默认关闭（SPROUTSYNC_AIR_SHT30_ENABLED = 0），适配当前仅插 E53_SC1 的现场，
 * 不向 I2C1 发送不存在的 0x44 寻址；借到 E53_IA1 后置 1 即可启用。
 */
#ifndef SPROUTSYNC_SHT30_H
#define SPROUTSYNC_SHT30_H

typedef enum {
    SPROUTSYNC_AIR_NOT_INSTALLED = 0,
    SPROUTSYNC_AIR_OK,
    SPROUTSYNC_AIR_INVALID
} SproutSyncAirStatus;

typedef struct {
    SproutSyncAirStatus status;
    float temperature_c;
    float humidity_pct;
} SproutSyncAirSample;

int SproutSyncSht30Init(void);
SproutSyncAirStatus SproutSyncSht30Read(SproutSyncAirSample *sample);
const char *SproutSyncAirQualityName(SproutSyncAirStatus status);

#endif
