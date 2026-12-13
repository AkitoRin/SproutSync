/**
 * @file sproutsync_input_state.h
 * @brief B 的只观察状态：按节点和 REAL/SIM 分开记账，不授予执行器许可。
 */
#ifndef SPROUTSYNC_INPUT_STATE_H
#define SPROUTSYNC_INPUT_STATE_H
#include "sproutsync_input_protocol.h"

#define SPROUTSYNC_INPUT_WINDOW_MS 30000ULL
#define SPROUTSYNC_INPUT_RECEIPTS 16U

typedef struct {
    uint64_t seq;
    uint64_t fingerprint;
    int used;
} SproutSyncInputReceipt;

typedef struct {
    int seen;
    char boot_id[SPROUTSYNC_INPUT_BOOT_MAX + 1U];
    /** 陌生启动标识出现后锁存；当前阶段由 B 重启重新建立观察。 */
    int session_conflict;
    char candidate_boot_id[SPROUTSYNC_INPUT_BOOT_MAX + 1U];
    uint64_t highest_seq;
    uint64_t last_uptime_ms;
    uint32_t last_tick;
    int node_observed;
    int field_seen;
    uint64_t field_seq;
    uint32_t field_tick;
    int field_observed;
    /** 失联后只让超过原节点高水位的新字段恢复观察。 */
    int field_recovery_required;
    uint64_t field_recovery_floor;
    double lux;
    SproutSyncCoverState cover_state;
    SproutSyncInputReceipt receipts[SPROUTSYNC_INPUT_RECEIPTS];
    unsigned int receipt_next;
} SproutSyncInputObservation;

typedef enum {
    SPROUTSYNC_INPUT_A_SLOT,
    SPROUTSYNC_INPUT_C_COVER_SLOT,
    SPROUTSYNC_INPUT_C_ANGLE_SLOT,
    SPROUTSYNC_INPUT_SLOT_COUNT
} SproutSyncInputSlot;

static inline SproutSyncInputSlot SproutSyncInputSlotForKind(SproutSyncInputKind kind)
{
    if (kind == SPROUTSYNC_INPUT_A_TELEMETRY) return SPROUTSYNC_INPUT_A_SLOT;
    if (kind == SPROUTSYNC_INPUT_C_TELEMETRY) return SPROUTSYNC_INPUT_C_ANGLE_SLOT;
    return SPROUTSYNC_INPUT_C_COVER_SLOT;
}

typedef struct {
    /** REAL/SIM 各自记录 A 遥测、C 盖状态/事件及 C 倾角；仅由接收任务访问。 */
    SproutSyncInputObservation nodes[2][SPROUTSYNC_INPUT_SLOT_COUNT];
} SproutSyncInputState;

typedef enum {
    SPROUTSYNC_INPUT_ACCEPTED,
    SPROUTSYNC_INPUT_DUPLICATE,
    SPROUTSYNC_INPUT_OLD,
    SPROUTSYNC_INPUT_RETAINED,
    SPROUTSYNC_INPUT_EXPIRED,
    SPROUTSYNC_INPUT_CANDIDATE,
    SPROUTSYNC_INPUT_COLLISION
} SproutSyncInputOutcome;

/** 清空本次 B 启动的观察内存；不可当作已确认 A/C 的身份认证。 */
void SproutSyncInputStateInit(SproutSyncInputState *state);
/** 网络断开或丢帧时撤销观察标志，保留会话、序号及冲突锁存。 */
void SproutSyncInputStateInvalidate(SproutSyncInputState *state);
/** 按接收 tick 计算展示超时；一旦过期就锁存失效，不因 tick 回绕复活。 */
void SproutSyncInputStateExpire(SproutSyncInputState *state, uint32_t now_tick, uint32_t frequency);
/**
 * 接纳一条已解析消息。调用方必须串行执行，并保证 frame 属于当前网络代次。
 * @param fingerprint 原始 Topic/JSON 字节的有界指纹，只辅助检测重投内容差异，非密码认证。
 * @param received_tick 原始入队时间，不能用解析完成时间替代。
 * @return 观察更新结果；任何结果均不代表物理安全或控制许可。
 */
SproutSyncInputOutcome SproutSyncInputStateApply(SproutSyncInputState *state,
    const SproutSyncInputMessage *message, uint64_t fingerprint, int retained,
    uint32_t received_tick, uint32_t now_tick, uint32_t frequency);
#endif
