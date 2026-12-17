/**
 * @file sproutsync_protocol.h
 * @brief SproutSync 节点遥测发布端使用的线上协议字段名。
 *
 * 本头文件与 contract/ 下的 C99 定义保持一致。把字段名集中在一个小头
 * 文件中，可以让生成的 JSON 更容易阅读，也能降低只改动一处字段拼写的风险。
 */
#ifndef SPROUTSYNC_PROTOCOL_H
#define SPROUTSYNC_PROTOCOL_H

#include "sproutsync_private_config.h"

/* Release tags add up to seven bytes. Keep all 128 random bits in the session id. */
#ifdef SPROUTSYNC_BUILD_TAG
#define SPROUTSYNC_BUILD_PREFIX SPROUTSYNC_BUILD_TAG "-"
#else
#define SPROUTSYNC_BUILD_PREFIX ""
#endif

/*
 * 节点身份在私有构建配置中选择，避免复制三套公共通信代码。
 * 当前支持 A、B、C 三种编译角色；没有明确选择时直接终止编译。
 */
#if defined(SPROUTSYNC_NODE_PROFILE_A) && !defined(SPROUTSYNC_NODE_PROFILE_B) && !defined(SPROUTSYNC_NODE_PROFILE_C)
#define SPROUTSYNC_NODE_ID "A"
#define SPROUTSYNC_BOOT_ID_PREFIX "boot-a-" SPROUTSYNC_BUILD_PREFIX
#define SPROUTSYNC_TELEMETRY_TOPIC "sproutsync/v1/telemetry/A"
#define SPROUTSYNC_QUALITY_FIELD "lux"
#define SPROUTSYNC_DATA_FIELD "lux"
#elif defined(SPROUTSYNC_NODE_PROFILE_B) && !defined(SPROUTSYNC_NODE_PROFILE_A) && !defined(SPROUTSYNC_NODE_PROFILE_C)
#define SPROUTSYNC_NODE_ID "B"
#define SPROUTSYNC_BOOT_ID_PREFIX "boot-b-" SPROUTSYNC_BUILD_PREFIX
#define SPROUTSYNC_TELEMETRY_TOPIC "sproutsync/v1/telemetry/B"
#define SPROUTSYNC_QUALITY_FIELD "feedbackLux"
#define SPROUTSYNC_DATA_FIELD "feedbackLux"
#elif defined(SPROUTSYNC_NODE_PROFILE_C) && !defined(SPROUTSYNC_NODE_PROFILE_A) && !defined(SPROUTSYNC_NODE_PROFILE_B)
#define SPROUTSYNC_NODE_ID "C"
#define SPROUTSYNC_BOOT_ID_PREFIX "boot-c-" SPROUTSYNC_BUILD_PREFIX
#define SPROUTSYNC_TELEMETRY_TOPIC "sproutsync/v1/telemetry/C"
#define SPROUTSYNC_STATE_TOPIC "sproutsync/v1/state/C"
#define SPROUTSYNC_EVENT_TOPIC "sproutsync/v1/event/C"
#else
#error "请在 sproutsync_private_config.h 中且只选择一个 SPROUTSYNC_NODE_PROFILE_A/B/C"
#endif

/** 当前 SproutSync MQTT 信封版本。 */
#define SPROUTSYNC_SCHEMA_VERSION 1
/** 当前 M1-B1 固件发布的消息类型。 */
#define SPROUTSYNC_KIND_TELEMETRY "telemetry"
#define SPROUTSYNC_KIND_EVENT "event"
/** 表示样本来自实际传感器采集路径；故障样本仍保留 REAL 并标记 invalid。 */
#define SPROUTSYNC_SOURCE_REAL "REAL"
#define SPROUTSYNC_QUALITY_OK "ok"
#define SPROUTSYNC_QUALITY_INVALID "invalid"

/* JSON 信封字段名。 */
#define SPROUTSYNC_FIELD_SCHEMA_VERSION "schemaVersion"
#define SPROUTSYNC_FIELD_KIND "kind"
#define SPROUTSYNC_FIELD_SENDER_ID "senderId"
#define SPROUTSYNC_FIELD_BOOT_ID "bootId"
#define SPROUTSYNC_FIELD_SEQ "seq"
#define SPROUTSYNC_FIELD_UPTIME_MS "uptimeMs"
#define SPROUTSYNC_FIELD_SOURCE "source"
#define SPROUTSYNC_FIELD_QUALITY "quality"
#define SPROUTSYNC_FIELD_DATA "data"
#endif
