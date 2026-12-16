/**
 * @file sproutsync_input_protocol.h
 * @brief B 接收 A/C 上报时使用的有界 JSON 校验与提取接口。
 *
 * 本模块遵循当前 MQTT v1 Schema 的输入路径，不负责 MQTT 认证、
 * 会话确认、去重、新鲜度、队列或执行器；解析成功不等于消息可信。
 */
#ifndef SPROUTSYNC_INPUT_PROTOCOL_H
#define SPROUTSYNC_INPUT_PROTOCOL_H

#include <stddef.h>
#include <stdint.h>

/** 接收端资源限制，单位均为字节，不包含字符串末尾的 NUL。 */
#define SPROUTSYNC_INPUT_TOPIC_MAX 63U
#define SPROUTSYNC_INPUT_PAYLOAD_MAX 768U
#define SPROUTSYNC_INPUT_BOOT_MAX 63U
#define SPROUTSYNC_INPUT_C_TELEMETRY_TOPIC "sproutsync/v1/telemetry/C"

typedef enum SproutSyncInputKind {
    SPROUTSYNC_INPUT_A_TELEMETRY = 0,
    SPROUTSYNC_INPUT_C_STATE,
    SPROUTSYNC_INPUT_C_EVENT,
    SPROUTSYNC_INPUT_C_TELEMETRY
} SproutSyncInputKind;

typedef enum SproutSyncInputSource {
    SPROUTSYNC_INPUT_REAL = 0,
    SPROUTSYNC_INPUT_SIM = 1
} SproutSyncInputSource;

typedef enum SproutSyncCoverState {
    SPROUTSYNC_COVER_UNKNOWN = 0,
    SPROUTSYNC_COVER_OPEN,
    SPROUTSYNC_COVER_CLOSED
} SproutSyncCoverState;

/** 复制后的解析结果，不持有 cJSON 或 MQTT 接收缓冲区的指针。 */
typedef struct SproutSyncInputMessage {
    SproutSyncInputKind kind;
    SproutSyncInputSource source;
    char boot_id[SPROUTSYNC_INPUT_BOOT_MAX + 1U];
    uint64_t seq;
    uint64_t uptime_ms;
    /** 字段存在不代表数值有效；null 或缺少 quality.lux=ok 均无效。 */
    int lux_present;
    int lux_valid;
    /** 显式质量项可撤销旧观察，不含 lux 的消息也保留这两项。 */
    int lux_quality_present;
    int lux_quality_ok;
    double lux;
    /** A 土壤原始值与标定百分比分开标识；calibrating 时仅 raw 有效，pct 不授予浇水观测。 */
    int soil_raw_present;
    int soil_raw_valid;
    uint64_t soil_raw;
    int soil_pct_present;
    int soil_pct_valid;
    double soil_moisture_pct;
    int soil_quality_present;
    int soil_quality_ok;
    int soil_calibrating;
    /** 没有 coverState 的合法 C 消息不得覆盖已有维护状态。 */
    int cover_present;
    int imu_quality_present;
    /** 仅明确出现 quality.imu=ok 时为真，不由 coverState 推断。 */
    int imu_valid;
    SproutSyncCoverState cover_state;
    /* Only a calibrated C state heartbeat may grant watering. */
    int pot_upright;
    int pot_tipped;
    /** 倾角各自有效，要求对应数值存在且 quality.imu=ok。单位为度。 */
    int pitch_valid;
    int roll_valid;
    double pitch_deg;
    double roll_deg;
    /** C 事件代码的本地资源上限为 63 字节；其他消息保持空串。 */
    char event_code[64];
} SproutSyncInputMessage;

/**
 * 按当前契约校验完整消息，并提取后续接收状态机需要的值。
 *
 * 只接受 telemetry/A、telemetry/C、state/C 和 event/C 的完整 Topic。拒绝截断 JSON、
 * 尾随垃圾、嵌入 NUL、重复键及超过接收资源上限的消息。bootId 可使用
 * 契约允许的旧格式，不强制新随机十六进制样式。固定 SDK cJSON 数字
 * token 缓存最多容纳 63 字节；超长数值写法也会作为资源限制拒绝。
 * 合法但缺少观测字段的消息可通过解析，其对应 present/valid 标记保持为零。
 *
 * @param topic 已由调用方转为 NUL 结尾的 Topic，最多 63 字节。
 * @param payload 原始 JSON 字节，可以没有 NUL 终止符。
 * @param payload_length JSON 的实际字节数，不包含末尾 NUL。
 * @param[out] out 完整成功时写入结果；失败时清零，调用者不得使用。
 * @return 完整校验成功返回 0；参数、JSON、契约或资源限制不满足返回 -1。
 */
int SproutSyncInputParse(const char *topic, const char *payload,
    size_t payload_length, SproutSyncInputMessage *out);

#endif
