#include <string.h>
#include "sproutsync_control.h"
#include "sproutsync_input_json.h"

static const char *const actions[] = {"WATER_ONCE", "SET_LIGHT", "STOP_ALL", "UPDATE_CONFIG"};
static const char *const safety_modes[] = {"INIT", "NORMAL", "MAINT", "FAULT"};

static const cJSON *Field(const cJSON *object, const char *name)
{
    return cJSON_GetObjectItemCaseSensitive(object, name);
}

static int IsText(const cJSON *item, const char *text)
{
    return cJSON_IsString(item) && strcmp(item->valuestring, text) == 0;
}

static int OptionalPositiveInteger(const cJSON *item, uint64_t *value)
{
    if (item == NULL) return 1;
    if (!SproutSyncInputJsonSafeInteger(item) || item->valuedouble == 0.0) return 0;
    *value = (uint64_t)item->valuedouble;
    return 1;
}

static int OptionalNumber(const cJSON *item, double min, double max, double *value)
{
    if (item == NULL) return 1;
    if (!cJSON_IsNumber(item) || !(item->valuedouble >= min && item->valuedouble <= max)) return 0;
    *value = item->valuedouble;
    return 1;
}

static int OptionalBool(const cJSON *item, int *value)
{
    if (item == NULL) return 1;
    if (!cJSON_IsBool(item)) return 0;
    *value = cJSON_IsTrue(item);
    return 1;
}

static int ReadConfig(const cJSON *object, SproutSyncConfigUpdate *config)
{
    static const char *const fields[] = {"luxLowThreshold", "soilDryThresholdPct", "waterDurationSec",
        "waterCooldownSec", "clearStop", "autoLight", "acceptNewSessions"};
    uint64_t seconds = 0U;
    double cooldown_seconds = 0.0;
    double cooldown_ms;

    if (!cJSON_IsObject(object) ||
        (object->child != NULL && !SproutSyncInputJsonOnlyFields(object, fields, sizeof(fields) / sizeof(fields[0])))) {
        return 0;
    }
    if (!OptionalNumber(Field(object, "luxLowThreshold"), 50.0, 5000.0, &config->lux_low_threshold) ||
        !OptionalNumber(Field(object, "soilDryThresholdPct"), 15.0, 60.0, &config->soil_dry_pct) ||
        !OptionalPositiveInteger(Field(object, "waterDurationSec"), &seconds) ||
        (seconds != 0U && (seconds < 5U || seconds > SPROUTSYNC_HARD_WATER_MAX_MS / 1000U)) ||
        !OptionalNumber(Field(object, "waterCooldownSec"), 60.0, 600.0, &cooldown_seconds) ||
        !OptionalBool(Field(object, "clearStop"), &config->clear_stop) ||
        !OptionalBool(Field(object, "autoLight"), &config->auto_light) ||
        !OptionalBool(Field(object, "acceptNewSessions"), &config->accept_new_sessions)) return 0;

    config->auto_water_ms = (uint32_t)seconds * 1000U;
    cooldown_ms = cooldown_seconds * 1000.0;
    config->water_cooldown_ms = (uint32_t)cooldown_ms;
    if (config->water_cooldown_ms < cooldown_ms) ++config->water_cooldown_ms;
    return 1;
}

static SproutSyncCommandValidation ReadCommand(const cJSON *root, SproutSyncCommand *command)
{
    static const char *const fields[] = {"schemaVersion", "kind", "senderId", "targetNodeId",
        "requestId", "issuedAtMs", "ttlMs", "data"};
    static const char *const data_fields[] = {"action", "durationMs", "origin", "lightOn", "config"};
    const cJSON *data = Field(root, "data");
    const cJSON *action = Field(data, "action");
    const cJSON *version = Field(root, "schemaVersion");
    const cJSON *issued = Field(root, "issuedAtMs");
    const cJSON *light = Field(data, "lightOn");
    const cJSON *config = Field(data, "config");
    const cJSON *origin = Field(data, "origin");
    char origin_text[SPROUTSYNC_INPUT_PAYLOAD_MAX + 1U];
    unsigned int index;

    for (index = 0; index < SPROUTSYNC_ACTION_COUNT && !IsText(action, actions[index]); ++index) {}
    if (index == SPROUTSYNC_ACTION_COUNT ||
        !SproutSyncInputJsonCopyNonblank(command->request_id, sizeof(command->request_id), Field(root, "requestId"))) {
        return SPROUTSYNC_COMMAND_UNCORRELATED;
    }
    command->action = (SproutSyncAction)index;
    if (!SproutSyncInputJsonOnlyFields(root, fields, sizeof(fields) / sizeof(fields[0])) ||
        !SproutSyncInputJsonOnlyFields(data, data_fields, sizeof(data_fields) / sizeof(data_fields[0])) ||
        !cJSON_IsNumber(version) || version->valuedouble != 1.0 ||
        !IsText(Field(root, "kind"), "command") || !IsText(Field(root, "senderId"), "SERVER") ||
        !IsText(Field(root, "targetNodeId"), "B") || !SproutSyncInputJsonSafeInteger(issued) ||
        !OptionalPositiveInteger(Field(root, "ttlMs"), &command->ttl_ms) ||
        !OptionalPositiveInteger(Field(data, "durationMs"), &command->duration_ms) ||
        !OptionalBool(light, &command->light_on) || (config != NULL && !cJSON_IsObject(config)) ||
        (origin != NULL && !SproutSyncInputJsonCopyNonblank(origin_text, sizeof(origin_text), origin))) {
        return SPROUTSYNC_COMMAND_INVALID;
    }
    command->issued_at_ms = (uint64_t)issued->valuedouble;
    if (command->action == SPROUTSYNC_WATER_ONCE && (command->ttl_ms == 0U ||
        command->duration_ms < 5000U || command->duration_ms > SPROUTSYNC_HARD_WATER_MAX_MS ||
        command->duration_ms % 1000U != 0U)) {
        return SPROUTSYNC_COMMAND_INVALID;
    }
    if (command->action == SPROUTSYNC_SET_LIGHT && light == NULL) return SPROUTSYNC_COMMAND_INVALID;
    if (command->action == SPROUTSYNC_UPDATE_CONFIG && !ReadConfig(config, &command->config)) {
        return SPROUTSYNC_COMMAND_INVALID_CONFIG;
    }
    return SPROUTSYNC_COMMAND_VALID;
}

SproutSyncCommandValidation SproutSyncCommandParse(
    const char *payload, size_t length, SproutSyncCommand *command)
{
    cJSON *root;
    (void)memset(command, 0, sizeof(*command));
    root = SproutSyncInputJsonParse(payload, length);
    if (root != NULL) {
        command->validation = ReadCommand(root, command);
        cJSON_Delete(root);
    }
    return command->validation;
}

int SproutSyncCommandExpired(const SproutSyncCommand *command, uint64_t elapsed_ms)
{
    uint64_t age_at_receipt = 0U;
    if (command->ttl_ms == 0U) return 0;
    if (command->received_at_ms > command->issued_at_ms) {
        age_at_receipt = command->received_at_ms - command->issued_at_ms;
    }
    return age_at_receipt >= command->ttl_ms || elapsed_ms >= command->ttl_ms - age_at_receipt;
}

static cJSON *DeviceEnvelope(const char *kind, const char *boot_id, uint64_t seq, uint64_t uptime_ms)
{
    cJSON *root = cJSON_CreateObject();
    if (root != NULL && cJSON_AddNumberToObject(root, "schemaVersion", 1) != NULL &&
        cJSON_AddStringToObject(root, "kind", kind) != NULL &&
        cJSON_AddStringToObject(root, "senderId", "B") != NULL &&
        cJSON_AddStringToObject(root, "bootId", boot_id) != NULL &&
        cJSON_AddNumberToObject(root, "seq", (double)seq) != NULL &&
        cJSON_AddNumberToObject(root, "uptimeMs", (double)uptime_ms) != NULL &&
        cJSON_AddStringToObject(root, "source", "REAL") != NULL) return root;
    cJSON_Delete(root);
    return NULL;
}

char *SproutSyncEncodeAck(const SproutSyncAck *ack, const char *boot_id, uint64_t seq, uint64_t uptime_ms)
{
    cJSON *root = DeviceEnvelope("ack", boot_id, seq, uptime_ms);
    cJSON *data = cJSON_AddObjectToObject(root, "data");
    char *json = NULL;

    if (data != NULL && cJSON_AddStringToObject(root, "requestId", ack->request_id) != NULL &&
        cJSON_AddStringToObject(data, "action", actions[ack->action]) != NULL &&
        cJSON_AddStringToObject(data, "status", ack->status) != NULL &&
        cJSON_AddStringToObject(data, "reasonCode", ack->reason) != NULL &&
        cJSON_AddNumberToObject(data, "actualDurationMs", (double)ack->actual_duration_ms) != NULL &&
        cJSON_AddStringToObject(data, "safetyModeAfter", safety_modes[ack->safety]) != NULL) {
        json = cJSON_PrintUnformatted(root);
    }
    cJSON_Delete(root);
    return json;
}

char *SproutSyncEncodeBState(const SproutSyncControlState *state, const char *boot_id,
    uint64_t seq, uint64_t uptime_ms)
{
    static const char *const pump_modes[] = {"IDLE", "RUNNING", "COOLDOWN"};
    static const char *const cover_states[] = {"UNKNOWN", "OPEN", "CLOSED"};
    cJSON *root = DeviceEnvelope("state", boot_id, seq, uptime_ms);
    cJSON *data = cJSON_AddObjectToObject(root, "data");
    cJSON *quality = cJSON_AddObjectToObject(root, "quality");
    char *json = NULL;

    if (data != NULL && quality != NULL &&
        cJSON_AddStringToObject(quality, "imu",
            state->cover_fresh ? "ok" : state->cover_state == SPROUTSYNC_COVER_UNKNOWN ? "invalid" : "stale") != NULL &&
        cJSON_AddStringToObject(data, "safetyMode", safety_modes[state->safety]) != NULL &&
        cJSON_AddStringToObject(data, "pumpMode", pump_modes[state->pump]) != NULL &&
        cJSON_AddBoolToObject(data, "lightOn", state->light_on) != NULL &&
        cJSON_AddStringToObject(data, "coverState", cover_states[state->cover_state]) != NULL &&
        cJSON_AddStringToObject(data, "faultCode", state->fault) != NULL) {
        json = cJSON_PrintUnformatted(root);
    }
    cJSON_Delete(root);
    return json;
}
