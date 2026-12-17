#ifndef SPROUTSYNC_CONTROL_H
#define SPROUTSYNC_CONTROL_H

#include <stdint.h>
#include "sproutsync_private_config.h"
#include "sproutsync_command_protocol.h"
#include "sproutsync_input_protocol.h"

#ifndef SPROUTSYNC_PUMP_RELAY_GPIO
#define SPROUTSYNC_PUMP_RELAY_GPIO 6
#endif
#ifndef SPROUTSYNC_LIGHT_RELAY_GPIO
#define SPROUTSYNC_LIGHT_RELAY_GPIO 14
#endif
#ifndef SPROUTSYNC_PUMP_RELAY_ACTIVE_HIGH
#define SPROUTSYNC_PUMP_RELAY_ACTIVE_HIGH 1
#endif
#ifndef SPROUTSYNC_LIGHT_RELAY_ACTIVE_HIGH
#define SPROUTSYNC_LIGHT_RELAY_ACTIVE_HIGH 1
#endif
#ifndef SPROUTSYNC_REQUIRE_CLOSED_COVER
#define SPROUTSYNC_REQUIRE_CLOSED_COVER 0
#endif
#ifndef SPROUTSYNC_DEFAULT_LUX_LOW_THRESHOLD
#define SPROUTSYNC_DEFAULT_LUX_LOW_THRESHOLD 2000
#endif
#ifndef SPROUTSYNC_DEFAULT_SOIL_DRY_PCT
#define SPROUTSYNC_DEFAULT_SOIL_DRY_PCT 30
#endif
#ifndef SPROUTSYNC_DEFAULT_WATER_PULSE_MS
#define SPROUTSYNC_DEFAULT_WATER_PULSE_MS 5000
#endif
#ifndef SPROUTSYNC_HARD_WATER_MAX_MS
#define SPROUTSYNC_HARD_WATER_MAX_MS 60000
#endif
#ifndef SPROUTSYNC_HARD_WATER_COOLDOWN_MS
#define SPROUTSYNC_HARD_WATER_COOLDOWN_MS 60000
#endif
#ifndef SPROUTSYNC_RELAY_SWITCH_DEADTIME_MS
#define SPROUTSYNC_RELAY_SWITCH_DEADTIME_MS 100
#endif
#ifndef SPROUTSYNC_AUTO_ADOPT_STALE_MS
#define SPROUTSYNC_AUTO_ADOPT_STALE_MS 45000
#endif

#if SPROUTSYNC_HARD_WATER_MAX_MS != 60000 || \
    SPROUTSYNC_HARD_WATER_COOLDOWN_MS < 60000 || SPROUTSYNC_HARD_WATER_COOLDOWN_MS > 600000 || \
    SPROUTSYNC_RELAY_SWITCH_DEADTIME_MS < 100 || SPROUTSYNC_DEFAULT_WATER_PULSE_MS < 5000 || \
    SPROUTSYNC_DEFAULT_WATER_PULSE_MS > SPROUTSYNC_HARD_WATER_MAX_MS || \
    SPROUTSYNC_DEFAULT_WATER_PULSE_MS % 1000 != 0 || SPROUTSYNC_AUTO_ADOPT_STALE_MS < 45000
#error "Unsafe B control timing configuration"
#endif

#define SPROUTSYNC_CONTROL_PERIOD_MS 20U
#define SPROUTSYNC_ACK_QUEUE_DEPTH 8U
#define SPROUTSYNC_REQUEST_HISTORY 16U

typedef enum {
    SPROUTSYNC_SAFETY_INIT, SPROUTSYNC_SAFETY_NORMAL, SPROUTSYNC_SAFETY_MAINT, SPROUTSYNC_SAFETY_FAULT
} SproutSyncSafetyMode;

typedef enum {
    SPROUTSYNC_PUMP_IDLE, SPROUTSYNC_PUMP_RUNNING, SPROUTSYNC_PUMP_COOLDOWN
} SproutSyncPumpMode;

typedef enum { SPROUTSYNC_RELAY_PUMP, SPROUTSYNC_RELAY_LIGHT } SproutSyncRelay;
typedef int (*SproutSyncRelayWrite)(SproutSyncRelay relay, int on);

typedef struct SproutSyncControlState {
    SproutSyncSafetyMode safety;
    SproutSyncPumpMode pump;
    SproutSyncCoverState cover_state;
    const char *fault;
    int cover_fresh;
    int light_on;
} SproutSyncControlState;

typedef struct SproutSyncAck {
    char request_id[SPROUTSYNC_REQUEST_ID_MAX + 1U];
    SproutSyncAction action;
    const char *status;
    const char *reason;
    uint64_t actual_duration_ms;
    SproutSyncSafetyMode safety;
} SproutSyncAck;

typedef struct {
    int cover_fresh;
    SproutSyncCoverState cover_state;
    int cover_open;
    int pot_tipped;
    int pot_upright;
    int input_fault;
    uint32_t input_generation;
    int lux_valid;
    double lux;
    int feedback_valid;
    double feedback_lux;
    int soil_valid;
    double soil_pct;
    uint32_t soil_tick;
    uint64_t soil_seq;
} SproutSyncControlInputs;

typedef struct {
    int active;
    uint64_t since;
} SproutSyncCondition;

typedef struct {
    SproutSyncRelayWrite write;
    SproutSyncControlState state;
    const char *hardware_fault;
    uint32_t frequency;
    uint32_t last_tick;
    uint64_t ticks;

    double lux_low_threshold;
    double soil_dry_pct;
    uint32_t auto_water_ms;
    uint32_t water_cooldown_ms;
    int manual_stop;
    uint64_t stop_order;

    int pump_on;
    int pump_pending;
    uint32_t water_duration_ms;
    SproutSyncCommand water_command;
    uint64_t pump_started;
    uint64_t pump_deadline;
    uint64_t pump_stopped;
    uint64_t cooldown_until;
    int watered;
    SproutSyncCondition dry;
    int soil_consumed;
    uint32_t consumed_soil_tick;
    uint64_t consumed_soil_seq;

    int light_on;
    int light_switched;
    uint64_t light_changed;
    int auto_light_on;
    SproutSyncCondition light_condition;
    int light_override;
    int override_on;
    uint64_t override_started;
    uint64_t override_duration_ms;
    char light_request[SPROUTSYNC_REQUEST_ID_MAX + 1U];

    SproutSyncAck acknowledgments[SPROUTSYNC_ACK_QUEUE_DEPTH];
    unsigned int ack_head;
    unsigned int ack_count;
    char requests[SPROUTSYNC_REQUEST_HISTORY][SPROUTSYNC_REQUEST_ID_MAX + 1U];
    unsigned int request_next;
} SproutSyncControl;

void SproutSyncControlInit(SproutSyncControl *control, uint32_t tick, uint32_t frequency,
    SproutSyncRelayWrite write, const char *initial_fault);
/* Normal commands reserve two ACKs. A separate slot stays available for STOP_ALL. */
int SproutSyncControlCanTakeCommand(const SproutSyncControl *control, int emergency_stop);
/* Returns true when an UPDATE_CONFIG requests adoption of current A/C candidates. */
int SproutSyncControlStep(SproutSyncControl *control, const SproutSyncControlInputs *inputs,
    const SproutSyncCommand *command, uint32_t tick);
/* Wake early for a pump deadline between two 20 ms checks. */
uint32_t SproutSyncControlDelay(const SproutSyncControl *control, uint32_t tick);
int SproutSyncControlPeekAck(const SproutSyncControl *control, SproutSyncAck *ack);
void SproutSyncControlPopAck(SproutSyncControl *control);

#endif
