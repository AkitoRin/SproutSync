#include <string.h>
#include "sproutsync_control.h"

#define LIGHT_HYSTERESIS_LUX 600U
#define LIGHT_DWELL_MS 10000U
#define LIGHT_STABLE_MS 2000U
#define SOIL_STABLE_MS 2000U
#define LIGHT_OVERRIDE_MS (30ULL * 60ULL * 1000ULL)

static uint64_t TicksForMs(const SproutSyncControl *control, uint32_t ms)
{
    return ((uint64_t)ms * control->frequency + 999ULL) / 1000ULL;
}

static uint64_t ElapsedMs(const SproutSyncControl *control, uint64_t ticks)
{
    return (ticks / control->frequency) * 1000ULL + ((ticks % control->frequency) * 1000ULL) / control->frequency;
}

static uint64_t WaterTicks(const SproutSyncControl *control, uint32_t ms)
{
    /* Final local limit applies to both manual and automatic runs. */
    return TicksForMs(control, ms < SPROUTSYNC_HARD_WATER_MAX_MS ? ms : SPROUTSYNC_HARD_WATER_MAX_MS);
}

static int CoolingDown(const SproutSyncControl *control)
{
    return control->ticks < control->cooldown_until;
}

static int InPumpDeadtime(const SproutSyncControl *control)
{
    return control->watered &&
        control->ticks - control->pump_stopped < TicksForMs(control, SPROUTSYNC_RELAY_SWITCH_DEADTIME_MS);
}

void SproutSyncControlInit(SproutSyncControl *control, uint32_t tick, uint32_t frequency,
    SproutSyncRelayWrite write, const char *initial_fault)
{
    (void)memset(control, 0, sizeof(*control));
    control->write = write;
    control->frequency = frequency == 0U ? 1000U : frequency;
    control->last_tick = tick;
    control->hardware_fault = initial_fault;
    if (control->hardware_fault == NULL && (write == NULL || frequency < 50U)) {
        control->hardware_fault = "CONTROL_INIT_FAILED";
    }
    control->state.safety = control->hardware_fault == NULL ? SPROUTSYNC_SAFETY_INIT : SPROUTSYNC_SAFETY_FAULT;
    control->state.fault = control->hardware_fault == NULL ? "NONE" : control->hardware_fault;
    control->lux_low_threshold = SPROUTSYNC_DEFAULT_LUX_LOW_THRESHOLD;
    control->soil_dry_pct = SPROUTSYNC_DEFAULT_SOIL_DRY_PCT;
    control->auto_water_ms = SPROUTSYNC_DEFAULT_WATER_PULSE_MS;
    control->water_cooldown_ms = SPROUTSYNC_HARD_WATER_COOLDOWN_MS;
}

int SproutSyncControlCanTakeCommand(const SproutSyncControl *control, int emergency_stop)
{
    unsigned int reserved = (control->water_command.request_id[0] != '\0') + (control->light_request[0] != '\0');
    return control->ack_count + reserved + (emergency_stop ? 1U : 3U) <= SPROUTSYNC_ACK_QUEUE_DEPTH;
}

static void AddAck(SproutSyncControl *control, const char *request_id, SproutSyncAction action,
    const char *status, const char *reason, uint64_t duration_ms)
{
    unsigned int index = (control->ack_head + control->ack_count) % SPROUTSYNC_ACK_QUEUE_DEPTH;
    SproutSyncAck *ack = &control->acknowledgments[index];
    (void)strcpy(ack->request_id, request_id);
    ack->action = action;
    ack->status = status;
    ack->reason = reason;
    ack->actual_duration_ms = duration_ms;
    ack->safety = control->state.safety;
    ++control->ack_count;
}

int SproutSyncControlPeekAck(const SproutSyncControl *control, SproutSyncAck *ack)
{
    if (control->ack_count == 0U) return 0;
    *ack = control->acknowledgments[control->ack_head];
    return 1;
}

void SproutSyncControlPopAck(SproutSyncControl *control)
{
    if (control->ack_count == 0U) return;
    control->ack_head = (control->ack_head + 1U) % SPROUTSYNC_ACK_QUEUE_DEPTH;
    --control->ack_count;
}

static int Drive(SproutSyncControl *control, SproutSyncRelay relay, int on)
{
    int *output = relay == SPROUTSYNC_RELAY_PUMP ? &control->pump_on : &control->light_on;
    if (*output == on) return 1;
    if (control->write(relay, on) != 0) {
        /* A failed write leaves the pin uncertain. Retry OFF and keep the opposite relay inhibited. */
        *output = 1;
        control->hardware_fault = "GPIO_FAULT";
        control->state.safety = SPROUTSYNC_SAFETY_FAULT;
        control->state.fault = control->hardware_fault;
        return 0;
    }
    *output = on;
    if (relay == SPROUTSYNC_RELAY_LIGHT) {
        control->light_switched = 1;
        control->light_changed = control->ticks;
    }
    return 1;
}

static void ObserveSafety(SproutSyncControl *control, const SproutSyncControlInputs *inputs)
{
    control->state.cover_state = inputs->cover_state;
    control->state.cover_fresh = inputs->cover_fresh;
    if (inputs->input_fault && control->hardware_fault == NULL) control->hardware_fault = "INPUT_FAULT";
    if (control->hardware_fault != NULL) {
        control->state.safety = SPROUTSYNC_SAFETY_FAULT;
        control->state.fault = control->hardware_fault;
    } else if (control->manual_stop || inputs->pot_tipped || inputs->cover_open) {
        control->state.safety = SPROUTSYNC_SAFETY_MAINT;
        control->state.fault = control->manual_stop ? "MANUAL_STOP" : inputs->pot_tipped ? "POT_TIPPED" : "COVER_OPEN";
    } else if (!inputs->pot_upright) {
        /* A transient tilt inhibits water without raising the confirmed tip alarm. */
        control->state.safety = SPROUTSYNC_SAFETY_INIT;
        control->state.fault = "NONE";
    } else {
        control->state.safety = SPROUTSYNC_SAFETY_NORMAL;
        control->state.fault = "NONE";
    }
}

static const char *RelayInterlock(const SproutSyncControl *control, const SproutSyncControlInputs *inputs)
{
    if (control->hardware_fault != NULL) return "REJECTED_FAULT";
    if (control->manual_stop) return "REJECTED_STOP_LATCHED";
    if (inputs->pot_tipped) return "REJECTED_POT_TIPPED";
    if (inputs->cover_open) return "REJECTED_MAINT_OPEN";
    return NULL;
}

static const char *WaterInterlock(const SproutSyncControl *control, const SproutSyncControlInputs *inputs)
{
    const char *reason = RelayInterlock(control, inputs);
    if (reason != NULL) return reason;
    if (!inputs->pot_upright) return "REJECTED_POT_UNCONFIRMED";
    if (SPROUTSYNC_REQUIRE_CLOSED_COVER &&
        (!inputs->cover_fresh || inputs->cover_state != SPROUTSYNC_COVER_CLOSED)) return "REJECTED_REQUIRE_COVER";
    return NULL;
}

static void FinishWater(SproutSyncControl *control, const char *failure)
{
    uint64_t actual_ms = 0U;
    if (control->pump_on) {
        actual_ms = ElapsedMs(control, control->ticks - control->pump_started);
        if (!Drive(control, SPROUTSYNC_RELAY_PUMP, 0)) failure = "ABORTED_SAFETY";
        control->watered = 1;
        control->pump_stopped = control->ticks;
        control->cooldown_until = control->ticks + TicksForMs(control, control->water_cooldown_ms);
    }
    control->pump_pending = 0;
    if (control->water_command.request_id[0] != '\0') {
        AddAck(control, control->water_command.request_id, SPROUTSYNC_WATER_ONCE,
            failure == NULL ? "completed" : "failed", failure == NULL ? "OK" : failure, actual_ms);
        control->water_command.request_id[0] = '\0';
    }
}

static void FinishLight(SproutSyncControl *control, const char *failure)
{
    if (control->light_request[0] != '\0') {
        AddAck(control, control->light_request, SPROUTSYNC_SET_LIGHT,
            failure == NULL ? "completed" : "failed", failure == NULL ? "OK" : failure, 0U);
        control->light_request[0] = '\0';
    }
}

static void EnforceSafety(SproutSyncControl *control, const SproutSyncControlInputs *inputs)
{
    if (WaterInterlock(control, inputs) != NULL ||
        (control->pump_on && control->water_command.request_id[0] == '\0' && !inputs->soil_valid)) {
        FinishWater(control, control->state.safety == SPROUTSYNC_SAFETY_INIT ?
            "ABORTED_POT_UNCONFIRMED" : "ABORTED_SAFETY");
    }
    if (RelayInterlock(control, inputs) != NULL) {
        (void)Drive(control, SPROUTSYNC_RELAY_LIGHT, 0);
        FinishLight(control, "ABORTED_SAFETY");
        control->light_override = 0;
        control->auto_light_on = 0;
        control->light_condition.active = 0;
    }
}

static int AlreadyReceived(SproutSyncControl *control, const char *id)
{
    for (unsigned int i = 0; i < SPROUTSYNC_REQUEST_HISTORY; ++i) {
        if (strcmp(control->requests[i], id) == 0) return 1;
    }
    (void)strcpy(control->requests[control->request_next], id);
    control->request_next = (control->request_next + 1U) % SPROUTSYNC_REQUEST_HISTORY;
    return 0;
}

static void EndLightOverride(SproutSyncControl *control)
{
    if (control->light_override) control->auto_light_on = control->override_on;
    control->light_override = 0;
    control->light_condition.active = 0;
}

static void UpdateConfig(SproutSyncControl *control, const SproutSyncConfigUpdate *update)
{
    if (update->lux_low_threshold != 0.0) {
        control->lux_low_threshold = update->lux_low_threshold;
        control->light_condition.active = 0;
    }
    if (update->soil_dry_pct != 0.0) {
        control->soil_dry_pct = update->soil_dry_pct;
        control->dry.active = 0;
    }
    if (update->auto_water_ms != 0U) {
        control->auto_water_ms = update->auto_water_ms;
        /* A shorter target can shorten this automatic run. Never extend a run in progress. */
        if (control->water_command.request_id[0] == '\0' && control->auto_water_ms < control->water_duration_ms) {
            control->water_duration_ms = control->auto_water_ms;
            if (control->pump_on) {
                control->pump_deadline = control->pump_started + WaterTicks(control, control->water_duration_ms);
            }
        }
    }
    if (update->water_cooldown_ms != 0U) {
        uint64_t deadline;
        control->water_cooldown_ms = update->water_cooldown_ms < SPROUTSYNC_HARD_WATER_COOLDOWN_MS ?
            SPROUTSYNC_HARD_WATER_COOLDOWN_MS : update->water_cooldown_ms;
        deadline = control->pump_stopped + TicksForMs(control, control->water_cooldown_ms);
        if (CoolingDown(control) && deadline > control->cooldown_until) control->cooldown_until = deadline;
    }
    if (update->clear_stop) control->manual_stop = 0;
    if (update->auto_light) {
        /* Start hysteresis from the physical light state if the override was interrupted. */
        FinishLight(control, "SUPERSEDED");
        control->light_override = 0;
        control->auto_light_on = control->light_on;
        control->light_condition.active = 0;
    }
}

static int HandleCommand(SproutSyncControl *control, const SproutSyncControlInputs *inputs,
    const SproutSyncCommand *command)
{
    const char *reason = NULL;
    if (command == NULL || command->validation == SPROUTSYNC_COMMAND_UNCORRELATED) return 0;
    if (command->retained) reason = "REJECTED_RETAINED";
    else if (command->validation == SPROUTSYNC_COMMAND_INVALID) reason = "REJECTED_INVALID_COMMAND";
    else if (AlreadyReceived(control, command->request_id)) reason = "REJECTED_DUPLICATE";
    else if (command->validation == SPROUTSYNC_COMMAND_INVALID_CONFIG) reason = "REJECTED_INVALID_CONFIG";
    else if (SproutSyncCommandExpired(command, ElapsedMs(control, (uint32_t)(control->last_tick - command->received_tick)))) {
        reason = "REJECTED_EXPIRED";
    } else if (command->action == SPROUTSYNC_WATER_ONCE) {
        reason = WaterInterlock(control, inputs);
        if (reason == NULL && (control->pump_pending || control->pump_on)) reason = "REJECTED_BUSY";
        if (reason == NULL && CoolingDown(control)) reason = "REJECTED_COOLDOWN";
        if (reason == NULL) {
            control->water_command = *command;
            control->water_duration_ms = (uint32_t)command->duration_ms;
            control->pump_pending = 1;
            AddAck(control, command->request_id, command->action, "accepted", "OK", 0U);
            return 0;
        }
    } else if (command->action == SPROUTSYNC_SET_LIGHT) {
        if (command->light_on || control->hardware_fault != NULL) reason = RelayInterlock(control, inputs);
        if (reason == NULL && command->light_on && (control->pump_on || control->pump_pending)) {
            reason = "REJECTED_PUMP_BUSY";
        }
        if (reason == NULL) {
            FinishLight(control, "SUPERSEDED");
            control->light_override = !control->manual_stop;
            control->override_on = command->light_on;
            control->override_started = control->ticks;
            control->override_duration_ms = command->duration_ms == 0U ? LIGHT_OVERRIDE_MS : command->duration_ms;
            control->light_condition.active = 0;
            (void)strcpy(control->light_request, command->request_id);
            return 0;
        }
    } else if (command->action == SPROUTSYNC_STOP_ALL) {
        control->manual_stop = 1;
        control->stop_order = command->order;
        control->light_override = 0;
        control->auto_light_on = 0;
        ObserveSafety(control, inputs);
        EnforceSafety(control, inputs);
        int off = !control->pump_on && !control->light_on;
        AddAck(control, command->request_id, command->action, off ? "completed" : "failed",
            off ? "OK" : "ABORTED_SAFETY", 0U);
        return 0;
    } else if (command->action == SPROUTSYNC_UPDATE_CONFIG) {
        if (control->manual_stop && command->config.clear_stop && command->order < control->stop_order) {
            reason = "REJECTED_STOP_LATCHED";
        } else {
            UpdateConfig(control, &command->config);
            ObserveSafety(control, inputs);
            AddAck(control, command->request_id, command->action, "completed", "OK", 0U);
            return command->config.accept_new_sessions;
        }
    }
    AddAck(control, command->request_id, command->action, "rejected", reason, 0U);
    return 0;
}

static int Stable(SproutSyncCondition *condition, const SproutSyncControl *control, int active, uint32_t ms)
{
    if (active && !condition->active) condition->since = control->ticks;
    condition->active = active;
    return active && control->ticks - condition->since >= TicksForMs(control, ms);
}

static int IsDry(const SproutSyncControl *control, const SproutSyncControlInputs *inputs)
{
    return inputs->soil_valid && inputs->soil_pct < control->soil_dry_pct;
}

static void MaybeQueueAutoWater(SproutSyncControl *control, const SproutSyncControlInputs *inputs)
{
    int post_cooldown_sample = !control->watered ||
        (!CoolingDown(control) && (uint32_t)(control->last_tick - inputs->soil_tick) <
            control->ticks - control->cooldown_until);
    int unused_sample = !control->soil_consumed || control->consumed_soil_seq != inputs->soil_seq ||
        control->consumed_soil_tick != inputs->soil_tick;
    int eligible = control->state.safety == SPROUTSYNC_SAFETY_NORMAL && WaterInterlock(control, inputs) == NULL &&
        !control->pump_on && !control->pump_pending && !CoolingDown(control) &&
        post_cooldown_sample && unused_sample && IsDry(control, inputs);
    if (!Stable(&control->dry, control, eligible, SOIL_STABLE_MS)) return;

    control->soil_consumed = 1;
    control->consumed_soil_seq = inputs->soil_seq;
    control->consumed_soil_tick = inputs->soil_tick;
    control->pump_pending = 1;
    control->water_duration_ms = control->auto_water_ms;
    control->dry.active = 0;
}

static void MaybeStartWater(SproutSyncControl *control, const SproutSyncControlInputs *inputs)
{
    if (!control->pump_pending) return;
    if (control->water_command.request_id[0] == '\0') {
        if (!IsDry(control, inputs)) {
            FinishWater(control, "ABORTED_SAFETY");
            return;
        }
    } else if (control->water_command.input_generation != inputs->input_generation) {
        FinishWater(control, "ABORTED_SAFETY");
        return;
    } else if (SproutSyncCommandExpired(&control->water_command,
        ElapsedMs(control, (uint32_t)(control->last_tick - control->water_command.received_tick)))) {
        FinishWater(control, "EXPIRED_BEFORE_START");
        return;
    }
    if (!Drive(control, SPROUTSYNC_RELAY_LIGHT, 0)) return;
    if (control->light_switched && control->ticks - control->light_changed <
        TicksForMs(control, SPROUTSYNC_RELAY_SWITCH_DEADTIME_MS)) return;
    control->pump_pending = 0;
    control->pump_started = control->ticks;
    control->pump_deadline = control->ticks + WaterTicks(control, control->water_duration_ms);
    (void)Drive(control, SPROUTSYNC_RELAY_PUMP, 1);
}

static void ApplyLight(SproutSyncControl *control, const SproutSyncControlInputs *inputs)
{
    if (control->light_override && (control->light_request[0] == '\0') &&
        ElapsedMs(control, control->ticks - control->override_started) >= control->override_duration_ms) {
        EndLightOverride(control);
    }
    if (RelayInterlock(control, inputs) != NULL) {
        /* SET_LIGHT(false) while stopped is a successful no-op. */
        FinishLight(control, control->hardware_fault == NULL ? NULL : "ABORTED_SAFETY");
        return;
    }
    if (control->pump_on || control->pump_pending || InPumpDeadtime(control)) {
        if (control->light_request[0] != '\0' && !control->override_on) FinishLight(control, NULL);
        control->light_condition.active = 0;
        return;
    }
    if (!control->light_override) {
        double lux = inputs->lux_valid ? inputs->lux : inputs->feedback_lux;
        int crossing = control->auto_light_on ? lux >= control->lux_low_threshold + LIGHT_HYSTERESIS_LUX :
            lux < control->lux_low_threshold;
        if (Stable(&control->light_condition, control, (inputs->lux_valid || inputs->feedback_valid) && crossing,
                LIGHT_STABLE_MS) && control->ticks - control->light_changed >= TicksForMs(control, LIGHT_DWELL_MS)) {
            control->auto_light_on = !control->auto_light_on;
            control->light_condition.active = 0;
        }
    }
    if (Drive(control, SPROUTSYNC_RELAY_LIGHT, control->light_override ? control->override_on : control->auto_light_on)) {
        if (control->light_request[0] != '\0') control->override_started = control->ticks;
        FinishLight(control, NULL);
    }
}

int SproutSyncControlStep(SproutSyncControl *control, const SproutSyncControlInputs *inputs,
    const SproutSyncCommand *command, uint32_t tick)
{
    int adopt_sessions = 0;
    control->ticks += (uint32_t)(tick - control->last_tick);
    control->last_tick = tick;
    ObserveSafety(control, inputs);
    EnforceSafety(control, inputs);

    if (command != NULL && command->action == SPROUTSYNC_STOP_ALL) {
        adopt_sessions = HandleCommand(control, inputs, command);
        command = NULL;
    }
    if (control->pump_on && control->ticks >= control->pump_deadline) FinishWater(control, NULL);
    if (command != NULL) adopt_sessions = HandleCommand(control, inputs, command);
    if (control->pump_on && control->ticks >= control->pump_deadline) FinishWater(control, NULL);
    MaybeQueueAutoWater(control, inputs);
    MaybeStartWater(control, inputs);
    ApplyLight(control, inputs);
    EnforceSafety(control, inputs);

    control->state.pump = control->pump_on ? SPROUTSYNC_PUMP_RUNNING :
        CoolingDown(control) ? SPROUTSYNC_PUMP_COOLDOWN : SPROUTSYNC_PUMP_IDLE;
    control->state.light_on = control->light_on;
    return adopt_sessions;
}

uint32_t SproutSyncControlDelay(const SproutSyncControl *control, uint32_t tick)
{
    uint64_t now = control->ticks + (uint32_t)(tick - control->last_tick);
    uint64_t next = control->ticks + TicksForMs(control, SPROUTSYNC_CONTROL_PERIOD_MS);
    if (control->pump_on && control->pump_deadline < next) next = control->pump_deadline;
    return now < next ? (uint32_t)(next - now) : 0U;
}
