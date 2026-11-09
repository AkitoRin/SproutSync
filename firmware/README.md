# Firmware Overlay

本目录只保存 SproutSync 自己维护的固件 overlay、协议、配置模板、集成说明和构建入口，不包含官方 BearPi SDK、工具链、out/ 或烧录产物。

固定 SDK commit、工具链、构建目标和相对集成路径写入后续的 sdk.lock.json。实现前必须在 Ubuntu 原生文件系统的专用构建副本中核对真实上游目录与 BUILD.gn。

P0 固件闭环包括 A/SC1 光照与后续土壤、环境遥测，B/SC1 补光和泵保护，C/SC2 姿态维护保护，以及三板 MQTT 身份、requestId、REAL/SIM 和失联保守策略。
