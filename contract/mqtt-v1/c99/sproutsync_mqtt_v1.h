/**
 * @file sproutsync_mqtt_v1.h
 * @brief 与 MQTT v1 线上协议共用的 C99 字段名和枚举字符串。
 *
 * 本文件只保存名称。JSON 解析、MQTT 传输、凭据和硬件策略由使用方的
 * 固件或应用负责。
 */
#ifndef SPROUTSYNC_MQTT_V1_H
#define SPROUTSYNC_MQTT_V1_H

/*
 * 这里保存与 message.schema.json、Node.js fixtures 相同的 C99 线上字段名。
 * 本头文件刻意不依赖 MQTT 客户端或 JSON 解析器。
 */
#include <stdint.h>

/** 可以在 JavaScript JSON number 中安全往返的最大整数。 */
#define SPROUTSYNC_SCHEMA_VERSION 1u
#define SPROUTSYNC_MAX_SAFE_JSON_INTEGER UINT64_C(9007199254740991)

/* 信封和命令字段名。 */
#define SS_FIELD_SCHEMA_VERSION "schemaVersion"
#define SS_FIELD_KIND "kind"
#define SS_FIELD_SENDER_ID "senderId"
#define SS_FIELD_DATA "data"
#define SS_FIELD_BOOT_ID "bootId"
#define SS_FIELD_SEQ "seq"
#define SS_FIELD_UPTIME_MS "uptimeMs"
#define SS_FIELD_SOURCE "source"
#define SS_FIELD_QUALITY "quality"
#define SS_FIELD_TARGET_NODE_ID "targetNodeId"
#define SS_FIELD_REQUEST_ID "requestId"
#define SS_FIELD_ISSUED_AT_MS "issuedAtMs"
#define SS_FIELD_TTL_MS "ttlMs"

#define SS_FIELD_ACTION "action"
#define SS_FIELD_DURATION_MS "durationMs"
#define SS_FIELD_ORIGIN "origin"
#define SS_FIELD_LIGHT_ON "lightOn"
#define SS_FIELD_CONFIG "config"
#define SS_FIELD_STATUS "status"
#define SS_FIELD_REASON_CODE "reasonCode"
#define SS_FIELD_ACTUAL_DURATION_MS "actualDurationMs"
#define SS_FIELD_SAFETY_MODE_AFTER "safetyModeAfter"

/* 遥测和状态字段名。 */
#define SS_FIELD_LUX "lux"
#define SS_FIELD_SOIL_RAW "soilRaw"
#define SS_FIELD_SOIL_MOISTURE_PCT "soilMoisturePct"
#define SS_FIELD_TEMPERATURE_C "temperatureC"
#define SS_FIELD_HUMIDITY_PCT "humidityPct"
#define SS_FIELD_FEEDBACK_LUX "feedbackLux"
#define SS_FIELD_PITCH_DEG "pitchDeg"
#define SS_FIELD_ROLL_DEG "rollDeg"
#define SS_FIELD_SAFETY_MODE "safetyMode"
#define SS_FIELD_PUMP_MODE "pumpMode"
#define SS_FIELD_COVER_STATE "coverState"
#define SS_FIELD_FAULT_CODE "faultCode"
#define SS_FIELD_EVENT_CODE "eventCode"

/* 消息类型值。 */
#define SS_KIND_TELEMETRY "telemetry"
#define SS_KIND_STATE "state"
#define SS_KIND_EVENT "event"
#define SS_KIND_COMMAND "command"
#define SS_KIND_ACK "ack"

/* 节点身份值。 */
#define SS_NODE_A "A"
#define SS_NODE_B "B"
#define SS_NODE_C "C"
#define SS_NODE_SERVER "SERVER"

/* 来源和质量值。 */
#define SS_SOURCE_REAL "REAL"
#define SS_SOURCE_SIM "SIM"

#define SS_QUALITY_OK "ok"
#define SS_QUALITY_STALE "stale"
#define SS_QUALITY_INVALID "invalid"
#define SS_QUALITY_NOT_INSTALLED "not_installed"
#define SS_QUALITY_CALIBRATING "calibrating"

/* 命令动作值。 */
#define SS_ACTION_WATER_ONCE "WATER_ONCE"
#define SS_ACTION_SET_LIGHT "SET_LIGHT"
#define SS_ACTION_STOP_ALL "STOP_ALL"
#define SS_ACTION_UPDATE_CONFIG "UPDATE_CONFIG"

/* 回执状态值。 */
#define SS_STATUS_ACCEPTED "accepted"
#define SS_STATUS_REJECTED "rejected"
#define SS_STATUS_RUNNING "running"
#define SS_STATUS_COMPLETED "completed"
#define SS_STATUS_FAILED "failed"

/* B 的安全状态和执行器状态值。 */
#define SS_SAFETY_INIT "INIT"
#define SS_SAFETY_NORMAL "NORMAL"
#define SS_SAFETY_MAINT "MAINT"
#define SS_SAFETY_FAULT "FAULT"

#define SS_PUMP_IDLE "IDLE"
#define SS_PUMP_RUNNING "RUNNING"
#define SS_PUMP_COOLDOWN "COOLDOWN"

#define SS_COVER_OPEN "OPEN"
#define SS_COVER_CLOSED "CLOSED"
#define SS_COVER_UNKNOWN "UNKNOWN"

#endif /* SPROUTSYNC_MQTT_V1_H */
