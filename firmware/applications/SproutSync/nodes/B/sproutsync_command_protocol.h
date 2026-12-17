#ifndef SPROUTSYNC_COMMAND_PROTOCOL_H
#define SPROUTSYNC_COMMAND_PROTOCOL_H

#include <stddef.h>
#include <stdint.h>

#define SPROUTSYNC_COMMAND_TOPIC "sproutsync/v1/command/B"
#define SPROUTSYNC_ACK_TOPIC "sproutsync/v1/ack/B"
#define SPROUTSYNC_B_STATE_TOPIC "sproutsync/v1/state/B"
#define SPROUTSYNC_REQUEST_ID_MAX 63U

typedef enum {
    SPROUTSYNC_WATER_ONCE,
    SPROUTSYNC_SET_LIGHT,
    SPROUTSYNC_STOP_ALL,
    SPROUTSYNC_UPDATE_CONFIG,
    SPROUTSYNC_ACTION_COUNT
} SproutSyncAction;

typedef enum {
    SPROUTSYNC_COMMAND_UNCORRELATED,
    SPROUTSYNC_COMMAND_INVALID,
    SPROUTSYNC_COMMAND_INVALID_CONFIG,
    SPROUTSYNC_COMMAND_VALID
} SproutSyncCommandValidation;

typedef struct {
    /* Zero means absent for numeric fields. The three flags act only when true. */
    double lux_low_threshold;
    double soil_dry_pct;
    uint32_t auto_water_ms;
    uint32_t water_cooldown_ms;
    int clear_stop;
    int auto_light;
    int accept_new_sessions;
} SproutSyncConfigUpdate;

typedef struct {
    char request_id[SPROUTSYNC_REQUEST_ID_MAX + 1U];
    SproutSyncAction action;
    SproutSyncCommandValidation validation;
    int retained;
    int light_on;
    uint64_t duration_ms;
    uint64_t issued_at_ms;
    uint64_t ttl_ms;
    uint64_t received_at_ms; /* UTC at arrival, or zero when the device has no UTC time. */
    uint32_t received_tick;
    uint32_t input_generation;
    uint64_t order;
    SproutSyncConfigUpdate config;
} SproutSyncCommand;

/* Correlatable rejected commands retain a valid requestId/action for the rejection ACK. */
SproutSyncCommandValidation SproutSyncCommandParse(
    const char *payload, size_t length, SproutSyncCommand *command);
int SproutSyncCommandExpired(const SproutSyncCommand *command, uint64_t elapsed_ms);

struct SproutSyncAck;
struct SproutSyncControlState;
/* The caller frees non-NULL JSON using cJSON_free. */
char *SproutSyncEncodeAck(const struct SproutSyncAck *ack, const char *boot_id,
    uint64_t seq, uint64_t uptime_ms);
char *SproutSyncEncodeBState(const struct SproutSyncControlState *state, const char *boot_id,
    uint64_t seq, uint64_t uptime_ms);

#endif
