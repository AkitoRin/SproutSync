/**
 * @file test_input_state.c
 * @brief 检查 B 的只观察状态、会话隔离、字段序号和展示超时。
 *
 * 本测试直接构造已解析消息，不使用 cJSON、网络或外设；不能作为三板
 * REAL 通信、安全控制或消息生成时间可信的证明。
 */
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "../../applications/SproutSync/nodes/B/sproutsync_input_state.h"

static unsigned int failures;

#define CHECK(condition) do { \
    if (!(condition)) { \
        printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #condition); \
        ++failures; \
    } \
} while (0)

/** 构造一条有效的字段观测，后续测试再显式改变质量或字段存在性。 */
static SproutSyncInputMessage Message(SproutSyncInputKind kind,
    SproutSyncInputSource source, const char *boot_id, uint64_t seq)
{
    SproutSyncInputMessage message = {0};
    message.kind = kind;
    message.source = source;
    (void)strcpy(message.boot_id, boot_id);
    message.seq = seq;
    message.uptime_ms = seq * 1000ULL;
    if (kind == SPROUTSYNC_INPUT_A_TELEMETRY) {
        message.lux_present = 1;
        message.lux_valid = 1;
        message.lux_quality_present = 1;
        message.lux_quality_ok = 1;
        message.lux = 123.5;
    } else {
        message.cover_present = 1;
        message.imu_valid = 1;
        message.imu_quality_present = 1;
        message.cover_state = SPROUTSYNC_COVER_CLOSED;
        if (kind == SPROUTSYNC_INPUT_C_EVENT) (void)strcpy(message.event_code, "OBSERVATION_ONLY");
    }
    return message;
}

/** 去掉目标字段及其质量声明，模拟合法但不涉及该字段的消息。 */
static void RemoveField(SproutSyncInputMessage *message)
{
    message->lux_present = message->lux_valid = 0;
    message->lux_quality_present = message->lux_quality_ok = 0;
    message->cover_present = message->imu_valid = message->imu_quality_present = 0;
}

static SproutSyncInputOutcome Apply(SproutSyncInputState *state,
    const SproutSyncInputMessage *message, uint64_t fingerprint, uint32_t tick)
{
    return SproutSyncInputStateApply(state, message, fingerprint, 0, tick, tick, 100U);
}

static void TestIndependentIdentities(void)
{
    SproutSyncInputState state;
    SproutSyncInputStateInit(&state);
    for (unsigned int source = 0; source < 2U; ++source) {
        SproutSyncInputMessage a = Message(SPROUTSYNC_INPUT_A_TELEMETRY,
            (SproutSyncInputSource)source, source == 0U ? "real-a" : "sim-a", 0);
        SproutSyncInputMessage c = Message(SPROUTSYNC_INPUT_C_STATE,
            (SproutSyncInputSource)source, source == 0U ? "real-c" : "sim-c", 0);
        a.lux = source == 0U ? 10.0 : 900.0;
        c.cover_state = source == 0U ? SPROUTSYNC_COVER_OPEN : SPROUTSYNC_COVER_CLOSED;
        CHECK(Apply(&state, &a, 10U + source, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
        CHECK(Apply(&state, &c, 20U + source, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    }
    CHECK(state.nodes[0][0].lux == 10.0);
    CHECK(state.nodes[1][0].lux == 900.0);
    CHECK(state.nodes[0][1].cover_state == SPROUTSYNC_COVER_OPEN);
    CHECK(state.nodes[1][1].cover_state == SPROUTSYNC_COVER_CLOSED);
    CHECK(strcmp(state.nodes[0][0].boot_id, "real-a") == 0);
    CHECK(strcmp(state.nodes[1][1].boot_id, "sim-c") == 0);
}

static void TestRetainedCannotCreateOrReplaceObservation(void)
{
    SproutSyncInputState state;
    SproutSyncInputMessage message = Message(SPROUTSYNC_INPUT_C_STATE, SPROUTSYNC_INPUT_REAL, "c-live", 10);
    SproutSyncInputStateInit(&state);
    CHECK(SproutSyncInputStateApply(&state, &message, 10U, 1, 100U, 100U, 100U) == SPROUTSYNC_INPUT_RETAINED);
    CHECK(!state.nodes[0][1].seen && !state.nodes[0][1].field_observed);
    CHECK(Apply(&state, &message, 10U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    (void)strcpy(message.boot_id, "retained-other-boot");
    message.seq = 900;
    CHECK(SproutSyncInputStateApply(&state, &message, 900U, 1, 2900U, 2900U, 100U) == SPROUTSYNC_INPUT_RETAINED);
    CHECK(state.nodes[0][1].highest_seq == 10U);
    CHECK(!state.nodes[0][1].session_conflict);
    CHECK(state.nodes[0][1].last_tick == 100U);
    SproutSyncInputStateExpire(&state, 3101U, 100U);
    CHECK(!state.nodes[0][1].field_observed);
}

static void TestDuplicateAndOldDoNotExtendWindow(void)
{
    SproutSyncInputState state;
    SproutSyncInputMessage message = Message(SPROUTSYNC_INPUT_A_TELEMETRY, SPROUTSYNC_INPUT_REAL, "a-one", 1);
    SproutSyncInputStateInit(&state);
    CHECK(Apply(&state, &message, 11U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(Apply(&state, &message, 11U, 3000U) == SPROUTSYNC_INPUT_DUPLICATE);
    message.seq = 0;
    message.uptime_ms = 0;
    message.lux = 999;
    CHECK(Apply(&state, &message, 12U, 3000U) == SPROUTSYNC_INPUT_OLD);
    CHECK(state.nodes[0][0].last_tick == 100U && state.nodes[0][0].field_tick == 100U);
    CHECK(state.nodes[0][0].lux == 123.5 && state.nodes[0][0].highest_seq == 1U);
    SproutSyncInputStateExpire(&state, 3100U, 100U);
    CHECK(state.nodes[0][0].field_observed);
    SproutSyncInputStateExpire(&state, 3101U, 100U);
    CHECK(!state.nodes[0][0].field_observed && !state.nodes[0][0].node_observed);
    message.seq = 1;
    message.uptime_ms = 1000;
    message.lux = 123.5;
    CHECK(Apply(&state, &message, 11U, 3200U) == SPROUTSYNC_INPUT_DUPLICATE);
    CHECK(!state.nodes[0][0].field_observed);
    message.seq = 2;
    message.uptime_ms = 2000;
    CHECK(Apply(&state, &message, 13U, 3300U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][0].field_observed);
}

static void TestCoverProjectionAcrossStateAndEvent(void)
{
    SproutSyncInputState state;
    SproutSyncInputMessage snapshot = Message(SPROUTSYNC_INPUT_C_STATE, SPROUTSYNC_INPUT_REAL, "c-one", 10);
    SproutSyncInputMessage event = Message(SPROUTSYNC_INPUT_C_EVENT, SPROUTSYNC_INPUT_REAL, "c-one", 20);
    SproutSyncInputStateInit(&state);
    CHECK(Apply(&state, &snapshot, 10U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    RemoveField(&event);
    CHECK(Apply(&state, &event, 20U, 200U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][1].highest_seq == 20U && state.nodes[0][1].field_seq == 10U);
    CHECK(state.nodes[0][1].field_tick == 100U);
    snapshot.seq = 15;
    snapshot.uptime_ms = 15000;
    snapshot.cover_state = SPROUTSYNC_COVER_OPEN;
    CHECK(Apply(&state, &snapshot, 15U, 300U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][1].highest_seq == 20U && state.nodes[0][1].last_tick == 200U);
    CHECK(state.nodes[0][1].field_seq == 15U && state.nodes[0][1].field_tick == 300U);
    CHECK(state.nodes[0][1].cover_state == SPROUTSYNC_COVER_OPEN);
    snapshot.seq = 14;
    snapshot.uptime_ms = 14000;
    snapshot.cover_state = SPROUTSYNC_COVER_CLOSED;
    CHECK(Apply(&state, &snapshot, 14U, 400U) == SPROUTSYNC_INPUT_OLD);
    CHECK(state.nodes[0][1].field_seq == 15U && state.nodes[0][1].cover_state == SPROUTSYNC_COVER_OPEN);
    event = Message(SPROUTSYNC_INPUT_C_EVENT, SPROUTSYNC_INPUT_REAL, "c-one", 21);
    event.cover_state = SPROUTSYNC_COVER_OPEN;
    CHECK(Apply(&state, &event, 21U, 500U) == SPROUTSYNC_INPUT_ACCEPTED);
    snapshot.seq = 19;
    snapshot.uptime_ms = 19000;
    CHECK(Apply(&state, &snapshot, 19U, 600U) == SPROUTSYNC_INPUT_OLD);
    CHECK(state.nodes[0][1].field_seq == 21U && state.nodes[0][1].cover_state == SPROUTSYNC_COVER_OPEN);
}

static void TestInvalidQualityAndMissingField(void)
{
    SproutSyncInputState state;
    SproutSyncInputMessage a = Message(SPROUTSYNC_INPUT_A_TELEMETRY, SPROUTSYNC_INPUT_REAL, "a-quality", 1);
    SproutSyncInputMessage c = Message(SPROUTSYNC_INPUT_C_STATE, SPROUTSYNC_INPUT_REAL, "c-quality", 1);
    SproutSyncInputStateInit(&state);
    CHECK(Apply(&state, &a, 1U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    a.seq = 2; a.uptime_ms = 2000; a.lux_valid = 0; a.lux_quality_ok = 0;
    CHECK(Apply(&state, &a, 2U, 200U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(!state.nodes[0][0].field_observed && state.nodes[0][0].field_seq == 2U);
    a = Message(SPROUTSYNC_INPUT_A_TELEMETRY, SPROUTSYNC_INPUT_REAL, "a-quality", 3);
    CHECK(Apply(&state, &a, 3U, 300U) == SPROUTSYNC_INPUT_ACCEPTED);
    a.seq = 4; a.uptime_ms = 4000; RemoveField(&a);
    a.lux_quality_present = 1; a.lux_quality_ok = 0;
    CHECK(Apply(&state, &a, 4U, 400U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(!state.nodes[0][0].field_observed && state.nodes[0][0].field_seq == 4U);
    a.seq = 5; a.uptime_ms = 5000; a.lux_quality_ok = 1;
    CHECK(Apply(&state, &a, 5U, 500U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(!state.nodes[0][0].field_observed);

    CHECK(Apply(&state, &c, 11U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    c.kind = SPROUTSYNC_INPUT_C_EVENT; c.seq = 2; c.uptime_ms = 2000; RemoveField(&c);
    CHECK(Apply(&state, &c, 12U, 200U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][1].field_observed && state.nodes[0][1].field_seq == 1U);
    c.seq = 4; c.uptime_ms = 4000; c.imu_quality_present = 1; c.imu_valid = 0;
    CHECK(Apply(&state, &c, 13U, 300U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(!state.nodes[0][1].field_observed && state.nodes[0][1].field_seq == 4U);
    c = Message(SPROUTSYNC_INPUT_C_STATE, SPROUTSYNC_INPUT_REAL, "c-quality", 3);
    CHECK(Apply(&state, &c, 14U, 350U) == SPROUTSYNC_INPUT_OLD);
    CHECK(!state.nodes[0][1].field_observed);
    c.seq = 5; c.uptime_ms = 5000; c.cover_state = SPROUTSYNC_COVER_UNKNOWN;
    CHECK(Apply(&state, &c, 15U, 400U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(!state.nodes[0][1].field_observed && state.nodes[0][1].cover_state == SPROUTSYNC_COVER_UNKNOWN);
    c.seq = 6; c.uptime_ms = 6000; c.cover_state = SPROUTSYNC_COVER_CLOSED;
    CHECK(Apply(&state, &c, 16U, 500U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][1].field_observed);
}

static void TestInvalidationRequiresNewFieldBeyondOriginalHighwater(void)
{
    SproutSyncInputState state;
    SproutSyncInputMessage c = Message(SPROUTSYNC_INPUT_C_STATE, SPROUTSYNC_INPUT_REAL, "c-reconnect", 10);
    SproutSyncInputMessage unrelated = Message(SPROUTSYNC_INPUT_C_EVENT, SPROUTSYNC_INPUT_REAL, "c-reconnect", 20);
    SproutSyncInputStateInit(&state);
    CHECK(Apply(&state, &c, 10U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    RemoveField(&unrelated);
    CHECK(Apply(&state, &unrelated, 20U, 200U) == SPROUTSYNC_INPUT_ACCEPTED);
    SproutSyncInputStateInvalidate(&state);
    CHECK(!state.nodes[0][1].field_observed && !state.nodes[0][1].node_observed);
    CHECK(state.nodes[0][1].highest_seq == 20U && state.nodes[0][1].field_recovery_floor == 20U);
    c.seq = 15; c.uptime_ms = 15000;
    (void)Apply(&state, &c, 15U, 300U);
    CHECK(!state.nodes[0][1].field_observed);
    unrelated.seq = 30; unrelated.uptime_ms = 30000;
    CHECK(Apply(&state, &unrelated, 30U, 400U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][1].node_observed && !state.nodes[0][1].field_observed);
    c.seq = 19; c.uptime_ms = 19000;
    (void)Apply(&state, &c, 19U, 500U);
    CHECK(!state.nodes[0][1].field_observed);
    c.seq = 25; c.uptime_ms = 25000;
    CHECK(Apply(&state, &c, 25U, 600U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][1].field_observed && state.nodes[0][1].field_seq == 25U);
    CHECK(state.nodes[0][1].highest_seq == 30U && state.nodes[0][1].last_tick == 400U);
}

/** 明确的质量失效也是字段投影，不能被较新但无关的事件序号挡住。 */
static void TestDelayedNegativeQualityHasOwnFieldSequence(void)
{
    SproutSyncInputState state;
    SproutSyncInputMessage c = Message(SPROUTSYNC_INPUT_C_STATE, SPROUTSYNC_INPUT_REAL, "c-negative", 10);
    SproutSyncInputMessage unrelated = Message(SPROUTSYNC_INPUT_C_EVENT, SPROUTSYNC_INPUT_REAL, "c-negative", 20);
    SproutSyncInputStateInit(&state);
    CHECK(Apply(&state, &c, 10U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    RemoveField(&unrelated);
    CHECK(Apply(&state, &unrelated, 20U, 200U) == SPROUTSYNC_INPUT_ACCEPTED);
    unrelated.seq = 15; unrelated.uptime_ms = 15000;
    unrelated.imu_quality_present = 1; unrelated.imu_valid = 0;
    CHECK(Apply(&state, &unrelated, 15U, 300U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(!state.nodes[0][1].field_observed && state.nodes[0][1].field_seq == 15U);
    CHECK(state.nodes[0][1].highest_seq == 20U && state.nodes[0][1].last_tick == 200U);
    c.seq = 14; c.uptime_ms = 14000;
    CHECK(Apply(&state, &c, 14U, 400U) == SPROUTSYNC_INPUT_OLD);
    CHECK(!state.nodes[0][1].field_observed);
    c.seq = 16; c.uptime_ms = 16000;
    CHECK(Apply(&state, &c, 16U, 500U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][1].field_observed && state.nodes[0][1].field_seq == 16U);
    unrelated.seq = 12; unrelated.uptime_ms = 12000;
    CHECK(Apply(&state, &unrelated, 12U, 600U) == SPROUTSYNC_INPUT_OLD);
    CHECK(state.nodes[0][1].field_observed && state.nodes[0][1].field_seq == 16U);
}

static void TestCandidatesAndIdentityCollisionsLatch(void)
{
    SproutSyncInputState state;
    SproutSyncInputMessage message = Message(SPROUTSYNC_INPUT_A_TELEMETRY, SPROUTSYNC_INPUT_REAL, "first", 0);
    SproutSyncInputStateInit(&state);
    CHECK(Apply(&state, &message, 1U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    (void)strcpy(message.boot_id, "candidate-one");
    CHECK(Apply(&state, &message, 2U, 200U) == SPROUTSYNC_INPUT_CANDIDATE);
    (void)strcpy(message.boot_id, "candidate-two");
    CHECK(Apply(&state, &message, 3U, 300U) == SPROUTSYNC_INPUT_CANDIDATE);
    CHECK(strcmp(state.nodes[0][0].candidate_boot_id, "candidate-one") == 0);
    (void)strcpy(message.boot_id, "first"); message.seq = 100; message.uptime_ms = 100000;
    CHECK(Apply(&state, &message, 4U, 400U) == SPROUTSYNC_INPUT_CANDIDATE);
    SproutSyncInputStateInvalidate(&state);
    CHECK(state.nodes[0][0].session_conflict && !state.nodes[0][0].field_observed);
    CHECK(Apply(&state, &message, 4U, 500U) == SPROUTSYNC_INPUT_CANDIDATE);
    SproutSyncInputStateInit(&state);
    CHECK(Apply(&state, &message, 4U, 600U) == SPROUTSYNC_INPUT_ACCEPTED);

    message.seq = 101; message.uptime_ms = 101000;
    CHECK(Apply(&state, &message, 5U, 700U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(Apply(&state, &message, 6U, 800U) == SPROUTSYNC_INPUT_COLLISION);
    CHECK(state.nodes[0][0].session_conflict && !state.nodes[0][0].node_observed);
    CHECK(!state.nodes[0][0].field_observed);
    SproutSyncInputStateInit(&state);
    CHECK(Apply(&state, &message, 5U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    message.seq = 102; message.uptime_ms = 1;
    CHECK(Apply(&state, &message, 7U, 200U) == SPROUTSYNC_INPUT_COLLISION);
    CHECK(state.nodes[0][0].session_conflict && !state.nodes[0][0].field_observed);
}

static void TestTickFrequencyWrapFutureAndBacklog(uint32_t frequency)
{
    SproutSyncInputState state;
    SproutSyncInputMessage message = Message(SPROUTSYNC_INPUT_A_TELEMETRY, SPROUTSYNC_INPUT_REAL, "clock", 1);
    uint32_t received = UINT32_MAX - frequency / 2U;
    uint32_t now = received + frequency;
    uint32_t deadline = received + 30U * frequency;
    SproutSyncInputStateInit(&state);
    CHECK(SproutSyncInputStateApply(&state, &message, 1U, 0, received, now, frequency) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][0].field_tick == received && state.nodes[0][0].field_observed);
    SproutSyncInputStateExpire(&state, deadline, frequency);
    CHECK(state.nodes[0][0].field_observed);
    SproutSyncInputStateExpire(&state, deadline + 1U, frequency);
    CHECK(!state.nodes[0][0].field_observed);
    /* 模拟计数器再绕一周后落回旧值；失效标志不能仅因差值变小恢复。 */
    SproutSyncInputStateExpire(&state, received + 1U, frequency);
    CHECK(!state.nodes[0][0].field_observed);

    SproutSyncInputStateInit(&state);
    CHECK(SproutSyncInputStateApply(&state, &message, 2U, 0, 1001U, 1000U, frequency) == SPROUTSYNC_INPUT_EXPIRED);
    CHECK(!state.nodes[0][0].seen);
    CHECK(SproutSyncInputStateApply(&state, &message, 3U, 0,
        1000U, 1000U + 31U * frequency, frequency) == SPROUTSYNC_INPUT_EXPIRED);
    CHECK(!state.nodes[0][0].seen);
    CHECK(SproutSyncInputStateApply(&state, &message, 4U, 0,
        1000U, 1000U + 29U * frequency, frequency) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][0].field_tick == 1000U);
    SproutSyncInputStateExpire(&state, 1000U + 30U * frequency + 1U, frequency);
    CHECK(!state.nodes[0][0].field_observed);
    SproutSyncInputStateInit(&state);
    CHECK(SproutSyncInputStateApply(&state, &message, 5U, 0, 1000U, 1000U, 0U) == SPROUTSYNC_INPUT_EXPIRED);
    CHECK(!state.nodes[0][0].seen);
}

static void TestSoilTrackIndependentFromLux(void)
{
    SproutSyncInputState state;
    SproutSyncInputMessage a = Message(SPROUTSYNC_INPUT_A_TELEMETRY, SPROUTSYNC_INPUT_REAL, "a-soil", 1);
    SproutSyncInputStateInit(&state);

    /* calibrating 土壤不得影响 lux 的 field_observed，也不授予 soil_observed。 */
    a.soil_quality_present = 1;
    a.soil_calibrating = 1;
    a.soil_raw_present = 1;
    a.soil_raw_valid = 1;
    a.soil_raw = 1420U;
    a.soil_pct_present = 1;
    a.soil_pct_valid = 0;
    CHECK(Apply(&state, &a, 101U, 100U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][0].field_observed && state.nodes[0][0].lux == 123.5);
    CHECK(!state.nodes[0][0].soil_observed && state.nodes[0][0].soil_calibrating);
    CHECK(state.nodes[0][0].soil_raw_valid && state.nodes[0][0].soil_raw == 1420U);

    /* 标定完成后 soil_observed 变 1，并保存百分比。 */
    a.seq = 2;
    a.uptime_ms = 2000;
    a.soil_calibrating = 0;
    a.soil_quality_ok = 1;
    a.soil_raw = 1200U;
    a.soil_pct_valid = 1;
    a.soil_moisture_pct = 55.5;
    CHECK(Apply(&state, &a, 102U, 200U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][0].soil_observed && !state.nodes[0][0].soil_calibrating);
    CHECK(state.nodes[0][0].soil_moisture_pct == 55.5 && state.nodes[0][0].soil_raw == 1200U);

    /* 土壤传感器失效只撤销 soil_observed，不撤销有效光照。 */
    a.seq = 3;
    a.uptime_ms = 3000;
    a.soil_quality_ok = 0;
    a.soil_raw_valid = 0;
    a.soil_pct_valid = 0;
    CHECK(Apply(&state, &a, 103U, 300U) == SPROUTSYNC_INPUT_ACCEPTED);
    CHECK(state.nodes[0][0].field_observed && !state.nodes[0][0].soil_observed);
}

int main(void)
{
    TestIndependentIdentities();
    TestRetainedCannotCreateOrReplaceObservation();
    TestDuplicateAndOldDoNotExtendWindow();
    TestCoverProjectionAcrossStateAndEvent();
    TestInvalidQualityAndMissingField();
    TestInvalidationRequiresNewFieldBeyondOriginalHighwater();
    TestDelayedNegativeQualityHasOwnFieldSequence();
    TestCandidatesAndIdentityCollisionsLatch();
    TestTickFrequencyWrapFutureAndBacklog(100U);
    TestTickFrequencyWrapFutureAndBacklog(1000U);
    TestSoilTrackIndependentFromLux();
    if (failures != 0U) {
        printf("FAIL input state: %u checks failed\n", failures);
        return 1;
    }
    puts("PASS input state: REAL/SIM A/C, sequence/field projection, retained, invalid quality, recovery floor, tick windows");
    return 0;
}
