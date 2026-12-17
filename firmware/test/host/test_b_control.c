#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "cJSON.h"
#include "sproutsync_control.h"

static SproutSyncControl control;
static SproutSyncControlInputs input;
static SproutSyncControlState last_state;
static char boot_id[48];
static uint64_t seq;
static uint64_t now_ms;
static uint32_t tick_base;
static unsigned int scenario;
static int pump_on, light_on, have_state, fail_next_write;
static unsigned int writes;
static int pump_was_on, light_was_on;
static uint64_t pump_off_at, light_off_at;

static uint32_t Tick(void) { return tick_base + (uint32_t)now_ms; }

static int Write(SproutSyncRelay relay, int on)
{
    ++writes;
    if (fail_next_write) {
        fail_next_write = 0;
        return -1;
    }
    if (relay == SPROUTSYNC_RELAY_PUMP) {
        if (on && light_was_on) assert(now_ms - light_off_at >= 100U);
        if (!on && pump_on) {
            pump_was_on = 1;
            pump_off_at = now_ms;
        }
        pump_on = on;
    } else {
        if (on && pump_was_on) assert(now_ms - pump_off_at >= 100U);
        if (!on && light_on) {
            light_was_on = 1;
            light_off_at = now_ms;
        }
        light_on = on;
    }
    assert(!(pump_on && light_on));
    return 0;
}

static void PrintFrame(const char *topic, char *json)
{
    assert(json != NULL);
    printf("%s\t%s\n", topic, json);
    cJSON_free(json);
}

static void EmitState(void)
{
    const SproutSyncControlState *state = &control.state;
    if (!have_state || state->safety != last_state.safety || state->pump != last_state.pump ||
        state->light_on != last_state.light_on || state->cover_fresh != last_state.cover_fresh ||
        state->cover_state != last_state.cover_state || strcmp(state->fault, last_state.fault) != 0) {
        PrintFrame(SPROUTSYNC_B_STATE_TOPIC, SproutSyncEncodeBState(state, boot_id, seq++, now_ms));
        last_state = *state;
        have_state = 1;
    }
}

static void Reset(const char *fault, uint32_t base)
{
    (void)snprintf(boot_id, sizeof(boot_id), "boot-b-host-%u", ++scenario);
    (void)memset(&input, 0, sizeof(input));
    now_ms = seq = writes = pump_off_at = light_off_at = 0U;
    pump_on = light_on = have_state = fail_next_write = pump_was_on = light_was_on = 0;
    tick_base = base;
    input.pot_upright = 1;
    if (SPROUTSYNC_REQUIRE_CLOSED_COVER) {
        input.cover_fresh = 1;
        input.cover_state = SPROUTSYNC_COVER_CLOSED;
    }
    SproutSyncControlInit(&control, Tick(), 1000U, Write, fault);
    assert(!control.pump_on && !control.state.light_on && writes == 0U);
    EmitState();
}

static int Step(const SproutSyncCommand *command)
{
    int adopt;
    if (command != NULL) assert(SproutSyncControlCanTakeCommand(&control,
        command->action == SPROUTSYNC_STOP_ALL && command->validation == SPROUTSYNC_COMMAND_VALID && !command->retained));
    adopt = SproutSyncControlStep(&control, &input, command, Tick());
    assert(!(pump_on && light_on));
    assert((control.state.pump == SPROUTSYNC_PUMP_RUNNING) == pump_on);
    assert(control.state.light_on == light_on);
    EmitState();
    return adopt;
}

static void Advance(uint64_t destination)
{
    assert(destination >= now_ms);
    while (now_ms < destination) {
        uint32_t interval = SproutSyncControlDelay(&control, Tick());
        assert(interval != 0U && interval <= SPROUTSYNC_CONTROL_PERIOD_MS);
        if (destination - now_ms < interval) interval = (uint32_t)(destination - now_ms);
        now_ms += interval;
        (void)Step(NULL);
    }
}

static SproutSyncCommand Command(const char *id, const char *data)
{
    SproutSyncCommand result;
    char json[SPROUTSYNC_INPUT_PAYLOAD_MAX + 1U];
    int length = snprintf(json, sizeof(json),
        "{\"schemaVersion\":1,\"kind\":\"command\",\"senderId\":\"SERVER\",\"targetNodeId\":\"B\","
        "\"requestId\":\"%s\",\"issuedAtMs\":1704067200000,\"ttlMs\":20000,\"data\":%s}", id, data);
    assert(length > 0 && (size_t)length < sizeof(json));
    (void)SproutSyncCommandParse(json, (size_t)length, &result);
    result.order = now_ms + 1U;
    result.received_tick = Tick();
    return result;
}

static void Ack(const char *id, const char *status, const char *reason, uint64_t duration)
{
    SproutSyncAck ack;
    assert(SproutSyncControlPeekAck(&control, &ack));
    assert(strcmp(ack.request_id, id) == 0 && strcmp(ack.status, status) == 0 && strcmp(ack.reason, reason) == 0);
    assert(ack.actual_duration_ms == duration);
    PrintFrame(SPROUTSYNC_ACK_TOPIC, SproutSyncEncodeAck(&ack, boot_id, seq++, now_ms));
    SproutSyncControlPopAck(&control);
}

static void Light(const char *id, int on)
{
    SproutSyncCommand command = Command(id, on ? "{\"action\":\"SET_LIGHT\",\"lightOn\":true}" :
        "{\"action\":\"SET_LIGHT\",\"lightOn\":false}");
    (void)Step(&command);
    Ack(id, "completed", "OK", 0U);
}

static void DrySample(uint64_t seq_value)
{
    input.soil_valid = 1;
    input.soil_pct = 20.0;
    input.soil_tick = Tick();
    input.soil_seq = seq_value;
    (void)Step(NULL);
}

static void TestAutoLight(void)
{
    Reset(NULL, 0U);
    input.lux_valid = input.feedback_valid = 1;
    input.feedback_lux = 100.0;
    input.lux = 3000.0;
    Advance(11000U);
    assert(!light_on);
    input.lux_valid = 0;
    (void)Step(NULL);
    Advance(12999U);
    assert(!light_on);
    Advance(13000U);
    assert(light_on);
    input.feedback_lux = 2600.0;
    (void)Step(NULL);
    Advance(15000U);
    assert(light_on);
    input.feedback_lux = 2300.0;
    (void)Step(NULL);
    Advance(25000U);
    assert(light_on);
    input.feedback_lux = 2600.0;
    (void)Step(NULL);
    Advance(26999U);
    assert(light_on);
    Advance(27000U);
    assert(!light_on);

    SproutSyncCommand command = Command("short-override", "{\"action\":\"SET_LIGHT\",\"lightOn\":true,\"durationMs\":100}");
    (void)Step(&command);
    Ack("short-override", "completed", "OK", 0U);
    Advance(27100U);
    assert(light_on && !control.light_override);
    Advance(36999U);
    assert(light_on);
    Advance(37000U);
    assert(!light_on);
}

static void TestLowLightThreshold(void)
{
    Reset(NULL, 0U);
    SproutSyncCommand command = Command("too-low", "{\"action\":\"UPDATE_CONFIG\",\"config\":{\"luxLowThreshold\":49}}");
    (void)Step(&command);
    Ack("too-low", "rejected", "REJECTED_INVALID_CONFIG", 0U);
    assert(control.lux_low_threshold == SPROUTSYNC_DEFAULT_LUX_LOW_THRESHOLD);

    input.lux_valid = 1;
    input.lux = 100.0;
    command = Command("low-light", "{\"action\":\"UPDATE_CONFIG\",\"config\":{\"luxLowThreshold\":50}}");
    (void)Step(&command);
    Ack("low-light", "completed", "OK", 0U);
    assert(control.lux_low_threshold == 50.0);
    Advance(11000U);
    assert(!control.auto_light_on && !light_on && writes == 0U);
    input.lux = 50.0;
    (void)Step(NULL);
    Advance(13000U);
    assert(!light_on);

    input.lux = 49.0;
    (void)Step(NULL);
    Advance(14999U);
    assert(!light_on);
    Advance(15000U);
    assert(control.auto_light_on && light_on);

    /* Once on, the 600 lx hysteresis still applies even in a dim room. */
    input.lux = 100.0;
    Advance(26000U);
    assert(light_on);
    input.lux = 649.0;
    (void)Step(NULL);
    Advance(28000U);
    assert(light_on);
    input.lux = 650.0;
    (void)Step(NULL);
    Advance(29999U);
    assert(light_on);
    Advance(30000U);
    assert(!control.auto_light_on && !light_on);
}

static void TestAutoWater(void)
{
    Reset(NULL, UINT32_MAX - 10100U);
    input.lux_valid = 1;
    input.lux = 100.0;
    Advance(10000U);
    assert(light_on);
    input.soil_pct = 20.0;
    Advance(12500U);
    assert(!pump_on);
    DrySample(1U);
    Advance(14499U);
    assert(light_on && !pump_on);
    Advance(14500U);
    assert(!light_on && !pump_on);
    Advance(14599U);
    assert(!light_on && !pump_on);
    Advance(14600U);
    assert(pump_on);
    Advance(19599U);
    assert(pump_on);
    Advance(19600U);
    assert(!pump_on && !light_on && control.state.pump == SPROUTSYNC_PUMP_COOLDOWN);
    Advance(19699U);
    assert(!light_on);
    Advance(19700U);
    assert(light_on);

    Advance(79000U);
    DrySample(2U);
    Advance(79600U);
    assert(control.state.pump == SPROUTSYNC_PUMP_IDLE);
    Advance(80000U);
    assert(!pump_on && light_on);
    DrySample(3U);
    Advance(82000U);
    assert(!pump_on && !light_on);
    Advance(82100U);
    assert(pump_on);
    Advance(87100U);
    assert(!pump_on && control.state.pump == SPROUTSYNC_PUMP_COOLDOWN);
}

static void TestManualWater(void)
{
    Reset(NULL, UINT32_MAX - 50U);
    Light("on", 1);
    SproutSyncCommand water = Command("max", "{\"action\":\"WATER_ONCE\",\"durationMs\":60000}");
    (void)Step(&water);
    Ack("max", "accepted", "OK", 0U);
    assert(!pump_on && !light_on);
    Advance(99U);
    assert(!pump_on && !light_on);
    Advance(100U);
    assert(pump_on && !light_on);
    (void)Step(&water);
    Ack("max", "rejected", "REJECTED_DUPLICATE", 0U);
    SproutSyncCommand light = Command("busy", "{\"action\":\"SET_LIGHT\",\"lightOn\":true}");
    (void)Step(&light);
    Ack("busy", "rejected", "REJECTED_PUMP_BUSY", 0U);
    SproutSyncCommand other = Command("busy-water", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&other);
    Ack("busy-water", "rejected", "REJECTED_BUSY", 0U);
    Advance(60099U);
    assert(pump_on);
    Advance(60100U);
    Ack("max", "completed", "OK", 60000U);

    light = Command("restore", "{\"action\":\"SET_LIGHT\",\"lightOn\":true}");
    (void)Step(&light);
    SproutSyncAck pending;
    assert(!SproutSyncControlPeekAck(&control, &pending));
    Advance(60199U);
    assert(!light_on);
    Advance(60200U);
    assert(light_on);
    Ack("restore", "completed", "OK", 0U);

    other = Command("cooling", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&other);
    Ack("cooling", "rejected", "REJECTED_COOLDOWN", 0U);
    Advance(120099U);
    other = Command("still-cooling", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&other);
    Ack("still-cooling", "rejected", "REJECTED_COOLDOWN", 0U);
    Advance(120100U);
    Light("off", 0);
    other = Command("after-cooldown", "{\"action\":\"WATER_ONCE\",\"durationMs\":17000}");
    (void)Step(&other);
    Ack("after-cooldown", "accepted", "OK", 0U);
    Advance(137199U);
    assert(pump_on && SproutSyncControlDelay(&control, Tick()) == 1U);
    Advance(137200U);
    Ack("after-cooldown", "completed", "OK", 17000U);
}

static void TestWaterDuration(void)
{
    Reset(NULL, 0U);
    SproutSyncCommand invalid = Command("over", "{\"action\":\"WATER_ONCE\",\"durationMs\":61000}");
    (void)Step(&invalid);
    Ack("over", "rejected", "REJECTED_INVALID_COMMAND", 0U);
    SproutSyncCommand profile = Command("auto17",
        "{\"action\":\"UPDATE_CONFIG\",\"config\":{\"waterDurationSec\":17,\"acceptNewSessions\":true}}");
    assert(Step(&profile));
    Ack("auto17", "completed", "OK", 0U);
    DrySample(1U);
    Advance(2000U);
    assert(pump_on);
    profile = Command("auto60", "{\"action\":\"UPDATE_CONFIG\",\"config\":{\"waterDurationSec\":60}}");
    (void)Step(&profile);
    Ack("auto60", "completed", "OK", 0U);
    Advance(18999U);
    assert(pump_on);
    Advance(19000U);
    assert(!pump_on);
    Advance(79001U);
    DrySample(2U);
    Advance(81001U);
    assert(pump_on);
    Advance(140999U);
    assert(pump_on);
    Advance(141001U);
    assert(!pump_on);

    Reset(NULL, 0U);
    DrySample(1U);
    Advance(2000U);
    assert(pump_on);
    input.soil_valid = 0;
    Advance(2020U);
    assert(!pump_on && control.state.pump == SPROUTSYNC_PUMP_COOLDOWN);
}

static void TestTrip(const char *fault, const char *rejection)
{
    Reset(NULL, 0U);
    SproutSyncCommand water = Command("trip-water", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&water);
    Ack("trip-water", "accepted", "OK", 0U);
    assert(pump_on);
    Advance(200U);
    const SproutSyncCommand *next = NULL;
    SproutSyncCommand stop;
    if (strcmp(fault, "POT_TIPPED") == 0) input.pot_tipped = 1;
    else if (strcmp(fault, "COVER_OPEN") == 0) {
        input.cover_open = input.cover_fresh = 1;
        input.cover_state = SPROUTSYNC_COVER_OPEN;
    } else {
        stop = Command("stop", "{\"action\":\"STOP_ALL\"}");
        next = &stop;
    }
    now_ms += 20U;
    (void)Step(next);
    assert(!pump_on && control.state.pump == SPROUTSYNC_PUMP_COOLDOWN);
    assert(control.state.safety == SPROUTSYNC_SAFETY_MAINT && strcmp(control.state.fault, fault) == 0);
    Ack("trip-water", "failed", "ABORTED_SAFETY", 220U);
    if (next != NULL) {
        Ack("stop", "completed", "OK", 0U);
        Light("allowed-off", 0);
        SproutSyncCommand light = Command("rejected-on", "{\"action\":\"SET_LIGHT\",\"lightOn\":true}");
        (void)Step(&light);
        Ack("rejected-on", "rejected", "REJECTED_STOP_LATCHED", 0U);
    }
    water = Command("interlocked", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&water);
    Ack("interlocked", "rejected", rejection, 0U);
    if (next != NULL) {
        SproutSyncCommand clear = Command("clear", "{\"action\":\"UPDATE_CONFIG\",\"config\":{\"clearStop\":true,\"acceptNewSessions\":true}}");
        assert(Step(&clear));
        Ack("clear", "completed", "OK", 0U);
        assert(control.state.safety == SPROUTSYNC_SAFETY_NORMAL && !light_on);
    }
}

static void TestPoseProtection(void)
{
    Reset(NULL, 0U);
    input.pot_upright = 0;
    DrySample(1U);
    Advance(3000U);
    assert(!pump_on && !control.pump_pending && control.state.safety == SPROUTSYNC_SAFETY_INIT);
    SproutSyncCommand water = Command("wait", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&water);
    Ack("wait", "rejected", "REJECTED_POT_UNCONFIRMED", 0U);
    input.pot_upright = 1;
    (void)Step(NULL);
    Advance(5000U);
    assert(pump_on);
    input.pot_upright = 0;
    Advance(5020U);
    assert(!pump_on && control.state.pump == SPROUTSYNC_PUMP_COOLDOWN);

    Reset(NULL, 0U);
    water = Command("lost-pose", "{\"action\":\"WATER_ONCE\",\"durationMs\":60000}");
    (void)Step(&water);
    Ack("lost-pose", "accepted", "OK", 0U);
    Advance(15200U);
    input.pot_upright = 0;
    Advance(15220U);
    Ack("lost-pose", "failed", "ABORTED_POT_UNCONFIRMED", 15220U);
    input.pot_upright = 1;
    Advance(16000U);
    assert(!pump_on && control.state.pump == SPROUTSYNC_PUMP_COOLDOWN);

    Reset(NULL, 0U);
    Light("on-before-pump", 1);
    water = Command("pending-water", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&water);
    Ack("pending-water", "accepted", "OK", 0U);
    assert(!pump_on && control.pump_pending);
    input.pot_upright = 0;
    Advance(20U);
    Ack("pending-water", "failed", "ABORTED_POT_UNCONFIRMED", 0U);
    assert(!pump_on && !control.pump_pending);
    Advance(200U);
    assert(!pump_on && light_on); /* A brief tilt does not trip the lamp. */

    for (int open = 0; open <= 1; ++open) {
        Reset(NULL, 0U);
        input.lux_valid = 1;
        input.lux = 20;
        Advance(10000U);
        assert(light_on);
        Light("prior-manual-on", 1);
        input.pot_tipped = !open;
        input.cover_open = open;
        Advance(10020U);
        assert(!light_on && !control.light_override && !control.auto_light_on);
        SproutSyncCommand on = Command("blocked-light", "{\"action\":\"SET_LIGHT\",\"lightOn\":true}");
        (void)Step(&on);
        Ack("blocked-light", "rejected", open ? "REJECTED_MAINT_OPEN" : "REJECTED_POT_TIPPED", 0U);
        Light("allowed-off", 0);
        Advance(25000U);
        assert(!light_on && !pump_on);
        input.pot_tipped = input.cover_open = 0;
        (void)Step(NULL);
        Advance(26999U);
        assert(!light_on);
        Advance(27000U);
        assert(light_on);
    }
}

static void TestCommandSafety(void)
{
    Reset("GPIO_INIT_FAILED", 0U);
    SproutSyncCommand command = Command("gpio-init", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&command);
    Ack("gpio-init", "rejected", "REJECTED_FAULT", 0U);
    assert(writes == 0U);

    Reset(NULL, 0U);
    fail_next_write = 1;
    command = Command("gpio-write", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&command);
    Ack("gpio-write", "accepted", "OK", 0U);
    Ack("gpio-write", "failed", "ABORTED_SAFETY", 0U);
    assert(!pump_on && !light_on && strcmp(control.state.fault, "GPIO_FAULT") == 0);

    Reset(NULL, 0U);
    command = Command("retained-stop", "{\"action\":\"STOP_ALL\",\"extra\":1}");
    command.retained = 1;
    (void)Step(&command);
    Ack("retained-stop", "rejected", "REJECTED_RETAINED", 0U);
    assert(!control.manual_stop);
    command = Command("stale", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    command.received_at_ms = command.issued_at_ms + command.ttl_ms;
    (void)Step(&command);
    Ack("stale", "rejected", "REJECTED_EXPIRED", 0U);
    command = Command("bad-config", "{\"action\":\"UPDATE_CONFIG\",\"config\":{\"luxLowThreshold\":3000,\"waterCooldownSec\":59}}");
    (void)Step(&command);
    Ack("bad-config", "rejected", "REJECTED_INVALID_CONFIG", 0U);
    assert(control.lux_low_threshold == SPROUTSYNC_DEFAULT_LUX_LOW_THRESHOLD);

    Light("before-expire", 1);
    command = Command("wait-expiry", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    command.ttl_ms = 50U;
    (void)Step(&command);
    Ack("wait-expiry", "accepted", "OK", 0U);
    Advance(60U);
    Ack("wait-expiry", "failed", "EXPIRED_BEFORE_START", 0U);
    assert(!pump_on);
    Advance(160U);

    command = Command("tuning", "{\"action\":\"UPDATE_CONFIG\",\"config\":{\"luxLowThreshold\":2500,\"soilDryThresholdPct\":40,\"waterDurationSec\":17,\"waterCooldownSec\":120,\"autoLight\":true}}");
    (void)Step(&command);
    Ack("tuning", "completed", "OK", 0U);
    assert(control.lux_low_threshold == 2500.0 && control.soil_dry_pct == 40.0 &&
        control.auto_water_ms == 17000U && control.water_cooldown_ms == 120000U && !control.light_override);
    command = Command("config-max", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&command);
    Ack("config-max", "accepted", "OK", 0U);
    Advance(5260U);
    Ack("config-max", "completed", "OK", 5000U);
    assert(control.state.pump == SPROUTSYNC_PUMP_COOLDOWN);
}

static void TestReplayAndQueue(void)
{
    Reset(NULL, 0U);
    SproutSyncCommand first = Command("old-id", "{\"action\":\"UPDATE_CONFIG\",\"config\":{}}");
    (void)Step(&first);
    Ack("old-id", "completed", "OK", 0U);
    (void)Step(&first);
    Ack("old-id", "rejected", "REJECTED_DUPLICATE", 0U);
    for (unsigned int i = 0; i < SPROUTSYNC_REQUEST_HISTORY; ++i) {
        char id[24];
        (void)snprintf(id, sizeof(id), "request-%u", i);
        SproutSyncCommand command = Command(id, "{\"action\":\"UPDATE_CONFIG\",\"config\":{}}");
        (void)Step(&command);
        Ack(id, "completed", "OK", 0U);
    }
    (void)Step(&first);
    Ack("old-id", "completed", "OK", 0U);

    SproutSyncCommand water = Command("queue-water", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&water);
    unsigned int queued = 0;
    for (; SproutSyncControlCanTakeCommand(&control, 0); ++queued) {
        char id[24];
        (void)snprintf(id, sizeof(id), "backlog-%u", queued);
        SproutSyncCommand command = Command(id, "{\"action\":\"UPDATE_CONFIG\",\"config\":{}}");
        (void)Step(&command);
    }
    assert(SproutSyncControlCanTakeCommand(&control, 1));
    SproutSyncCommand stop = Command("queue-stop", "{\"action\":\"STOP_ALL\"}");
    now_ms += 20U;
    (void)Step(&stop);
    assert(!pump_on && control.state.pump == SPROUTSYNC_PUMP_COOLDOWN);
    Ack("queue-water", "accepted", "OK", 0U);
    for (unsigned int i = 0; i < queued; ++i) {
        char id[24];
        (void)snprintf(id, sizeof(id), "backlog-%u", i);
        Ack(id, "completed", "OK", 0U);
    }
    Ack("queue-water", "failed", "ABORTED_SAFETY", 20U);
    Ack("queue-stop", "completed", "OK", 0U);
}

static void TestCoverPolicy(void)
{
    Reset(NULL, 0U);
    input.cover_fresh = 0;
    input.cover_state = SPROUTSYNC_COVER_UNKNOWN;
    SproutSyncCommand water = Command("unknown-cover", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
    (void)Step(&water);
    if (SPROUTSYNC_REQUIRE_CLOSED_COVER) {
        Ack("unknown-cover", "rejected", "REJECTED_REQUIRE_COVER", 0U);
        assert(!pump_on);
        input.cover_state = SPROUTSYNC_COVER_CLOSED;
        water = Command("stale-cover", "{\"action\":\"WATER_ONCE\",\"durationMs\":5000}");
        (void)Step(&water);
        Ack("stale-cover", "rejected", "REJECTED_REQUIRE_COVER", 0U);
    } else {
        Ack("unknown-cover", "accepted", "OK", 0U);
        assert(pump_on);
        Advance(5000U);
        Ack("unknown-cover", "completed", "OK", 5000U);
    }
}

static int ParseFile(const char *path)
{
    char payload[SPROUTSYNC_INPUT_PAYLOAD_MAX + 1U];
    FILE *file = fopen(path, "rb");
    SproutSyncCommand command;
    size_t length;
    if (file == NULL) return 90;
    length = fread(payload, 1U, sizeof(payload), file);
    if (ferror(file)) { (void)fclose(file); return 91; }
    (void)fclose(file);
    return (int)SproutSyncCommandParse(payload, length, &command);
}

int main(int argc, char **argv)
{
    if (argc == 3 && strcmp(argv[1], "--parse") == 0) return ParseFile(argv[2]);
    assert(argc == 1);
    TestCoverPolicy();
    TestPoseProtection();
    TestAutoLight();
    TestLowLightThreshold();
    TestAutoWater();
    TestManualWater();
    TestWaterDuration();
    TestTrip("POT_TIPPED", "REJECTED_POT_TIPPED");
    TestTrip("COVER_OPEN", "REJECTED_MAINT_OPEN");
    TestTrip("MANUAL_STOP", "REJECTED_STOP_LATCHED");
    TestCommandSafety();
    TestReplayAndQueue();
    printf("PASS B controller (requireClosedCover=%d)\n", SPROUTSYNC_REQUIRE_CLOSED_COVER);
    return 0;
}
