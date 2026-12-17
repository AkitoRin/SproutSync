# A 节点

A 为环境与土壤采集节点，发布 `sproutsync/v1/telemetry/A`（QoS 0）：

- **光照（`lux`）**：通过 `E53_SC1` 或 `E53_IA1` 板载 `BH1750`（I2C1 `GPIO_0/1`，地址 `0x23`）采集。
- **土壤湿度（`soilRaw` / `soilMoisturePct`）**：通过外接 3.3V 电容式土壤湿度传感器（`HW-390 V2.0`）接入 `IO11`（`GPIO_11` / `WIFI_IOT_ADC_CHANNEL_5`），显式关闭 `GPIO_11` 内部上拉并做 5 次采样中位数滤波。未完成干/湿两点实测标定前（`SPROUTSYNC_SOIL_CALIBRATED=0`）上报真实 `soilRaw` 与 `quality.soil="calibrating"`；写入实测 `SPROUTSYNC_SOIL_RAW_DRY` 与 `SPROUTSYNC_SOIL_RAW_WET` 并启用标定后上报 `0–100%` 与 `quality.soil="ok"`。
- **空气温湿度（`temperatureC` / `humidityPct`，可选）**：默认 `SPROUTSYNC_AIR_SHT30_ENABLED=0`（适配 `E53_SC1`，上报 `quality.air="not_installed"`）；换装 `E53_IA1` 后置 `1` 即可通过 `SHT30`（I2C1 地址 `0x44`，含 CRC-8 校验）采集。

私有配置模板见 `config/sproutsync_private_config_a.h.example`。
