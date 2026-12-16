/**
 * @file sproutsync_input_protocol.c
 * @brief 按当前 MQTT v1 契约校验 B 的输入，不执行任何设备动作。
 *
 * SDK cJSON 负责建树和字段读取；有界词法检查补足其宽松数字解析、字符串
 * 控制字符和 NUL 的边界。字段规则对应 message.schema.json 与 validate.mjs，
 * 不要求 bootId 使用新样式，也不把结构校验当作认证或新鲜度判定。
 */
#include <float.h>
#include <string.h>

#include "cJSON.h"
#include "sproutsync_input_json.h"
#include "sproutsync_input_protocol.h"

#define INPUT_SAFE_INTEGER_MAX 9007199254740991.0
/* 合法信封最多只有根、data/quality 两层；多留两层供拒绝非法输入。 */
#define INPUT_JSON_DEPTH_MAX 4U

static int IsJsonSpace(unsigned char value)
{
    return value == ' ' || value == '\t' || value == '\r' || value == '\n';
}

/** 读取一个严格 UTF-8 码点，拒绝过长编码、代理项和越界值。 */
static int ReadCodePoint(const unsigned char **cursor, const unsigned char *end, unsigned int *value)
{
    const unsigned char *next = *cursor;
    unsigned int code;
    unsigned int remaining;
    unsigned int minimum;

    if (next == end) return 0;
    code = *next++;
    if (code < 0x80U) {
        *cursor = next;
        *value = code;
        return 1;
    }
    if (code >= 0xc2U && code <= 0xdfU) {
        code &= 0x1fU; remaining = 1U; minimum = 0x80U;
    } else if (code >= 0xe0U && code <= 0xefU) {
        code &= 0x0fU; remaining = 2U; minimum = 0x800U;
    } else if (code >= 0xf0U && code <= 0xf4U) {
        code &= 0x07U; remaining = 3U; minimum = 0x10000U;
    } else {
        return 0;
    }
    while (remaining-- > 0U) {
        if (next == end || (*next & 0xc0U) != 0x80U) return 0;
        code = (code << 6) | (*next++ & 0x3fU);
    }
    if (code < minimum || code > 0x10ffffU || (code >= 0xd800U && code <= 0xdfffU)) return 0;
    *cursor = next;
    *value = code;
    return 1;
}

/** 对齐 JavaScript 正则 \S 的空白字符集合，不依赖设备的 locale。 */
static int IsSchemaSpace(unsigned int code)
{
    return (code >= 0x09U && code <= 0x0dU) || code == 0x20U || code == 0xa0U ||
        code == 0x1680U || (code >= 0x2000U && code <= 0x200aU) || code == 0x2028U ||
        code == 0x2029U || code == 0x202fU || code == 0x205fU || code == 0x3000U || code == 0xfeffU;
}

static int HasNonblankText(const char *text)
{
    const unsigned char *cursor;
    const unsigned char *end;
    int nonblank = 0;
    unsigned int code;

    if (text == NULL || text[0] == '\0') return 0;
    cursor = (const unsigned char *)text;
    end = cursor + strlen(text);
    while (cursor != end) {
        if (!ReadCodePoint(&cursor, end, &code)) return 0;
        if (!IsSchemaSpace(code)) nonblank = 1;
    }
    return nonblank;
}

static int HexValue(unsigned char value)
{
    if (value >= '0' && value <= '9') return value - '0';
    if (value >= 'a' && value <= 'f') return value - 'a' + 10;
    if (value >= 'A' && value <= 'F') return value - 'A' + 10;
    return -1;
}

/**
 * 检查原始字符串词法，拒绝解码后产生 NUL 的 \u0000。
 *
 * 这项接收限制防止 cJSON 的 C 字符串被中途截断；合法的字面量反斜杠
 * 后接 u0000 不会误判。代理项配对由后续 cJSON 解析继续检查。
 */
static int ScanString(const unsigned char **cursor, const unsigned char *end)
{
    const unsigned char *next = *cursor + 1;
    while (next != end) {
        unsigned char value = *next++;
        if (value == '"') { *cursor = next; return 1; }
        if (value < 0x20U) return 0;
        if (value == '\\') {
            unsigned int code = 0;
            if (next == end) return 0;
            value = *next++;
            if (value == 'u') {
                for (size_t i = 0; i < 4U; ++i) {
                    int digit;
                    if (next == end || (digit = HexValue(*next++)) < 0) return 0;
                    code = (code << 4) | (unsigned int)digit;
                }
                if (code == 0U) return 0;
            } else if (strchr("\"\\/bfnrt", value) == NULL) {
                return 0;
            }
        } else if (value >= 0x80U) {
            unsigned int code;
            --next;
            if (!ReadCodePoint(&next, end, &code)) return 0;
        }
    }
    return 0;
}

static int IsValueEnd(const unsigned char *cursor, const unsigned char *end)
{
    return cursor == end || IsJsonSpace(*cursor) || *cursor == ',' || *cursor == ']' || *cursor == '}';
}

/** 严格检查 JSON 数字，拒绝前导零、空小数部分、空指数和前缀解析。 */
static int ScanNumber(const unsigned char **cursor, const unsigned char *end)
{
    const unsigned char *next = *cursor;
    if (next != end && *next == '-') ++next;
    if (next == end) return 0;
    if (*next == '0') {
        ++next;
    } else {
        if (*next < '1' || *next > '9') return 0;
        do { ++next; } while (next != end && *next >= '0' && *next <= '9');
    }
    if (next != end && *next == '.') {
        ++next;
        if (next == end || *next < '0' || *next > '9') return 0;
        do { ++next; } while (next != end && *next >= '0' && *next <= '9');
    }
    if (next != end && (*next == 'e' || *next == 'E')) {
        ++next;
        if (next != end && (*next == '+' || *next == '-')) ++next;
        if (next == end || *next < '0' || *next > '9') return 0;
        do { ++next; } while (next != end && *next >= '0' && *next <= '9');
    }
    if (!IsValueEnd(next, end)) return 0;
    *cursor = next;
    return 1;
}

/** 检查有界词法和嵌套深度，结构与键值关系由 cJSON/契约检查负责。 */
static int CheckJsonLexemes(const char *payload, size_t length)
{
    const unsigned char *cursor = (const unsigned char *)payload;
    const unsigned char *end = cursor + length;
    unsigned int depth = 0;

    while (cursor != end) {
        unsigned char value = *cursor;
        if (IsJsonSpace(value) || value == ':' || value == ',') {
            ++cursor;
        } else if (value == '{' || value == '[') {
            if (++depth > INPUT_JSON_DEPTH_MAX) return 0;
            ++cursor;
        } else if (value == '}' || value == ']') {
            if (depth == 0U) return 0;
            --depth; ++cursor;
        } else if (value == '"') {
            if (!ScanString(&cursor, end)) return 0;
        } else if (value == '-' || (value >= '0' && value <= '9')) {
            if (!ScanNumber(&cursor, end)) return 0;
        } else {
            const char *literal;
            size_t literal_length;
            if (value == 't') literal = "true";
            else if (value == 'f') literal = "false";
            else if (value == 'n') literal = "null";
            else return 0;
            literal_length = strlen(literal);
            if ((size_t)(end - cursor) < literal_length || memcmp(cursor, literal, literal_length) != 0) return 0;
            cursor += literal_length;
            if (!IsValueEnd(cursor, end)) return 0;
        }
    }
    return depth == 0U;
}

/** 重复键按解码后的大小写敏感名称比较，包含 data/quality 内的重复。 */
static int HasUniqueKeys(const cJSON *item)
{
    const cJSON *child;
    for (child = item->child; child != NULL; child = child->next) {
        const cJSON *other;
        if (cJSON_IsObject(item)) {
            if (child->string == NULL) return 0;
            for (other = child->next; other != NULL; other = other->next) {
                if (other->string == NULL || strcmp(child->string, other->string) == 0) return 0;
            }
        }
        if (!HasUniqueKeys(child)) return 0;
    }
    return 1;
}

static const cJSON *Field(const cJSON *object, const char *name)
{
    return cJSON_GetObjectItemCaseSensitive(object, name);
}

static int IsText(const cJSON *item, const char *expected)
{
    return cJSON_IsString(item) && item->valuestring != NULL && strcmp(item->valuestring, expected) == 0;
}

static int IsOneOf(const cJSON *item, const char *const *values, size_t count)
{
    for (size_t i = 0; i < count; ++i) if (IsText(item, values[i])) return 1;
    return 0;
}

int SproutSyncInputJsonOnlyFields(const cJSON *object, const char *const *names, size_t count)
{
    const cJSON *child;
    if (!cJSON_IsObject(object) || object->child == NULL) return 0;
    for (child = object->child; child != NULL; child = child->next) {
        size_t i;
        for (i = 0; i < count; ++i) if (strcmp(child->string, names[i]) == 0) break;
        if (i == count) return 0;
    }
    return 1;
}

static int IsFiniteNumber(const cJSON *item)
{
    return cJSON_IsNumber(item) && item->valuedouble >= -DBL_MAX && item->valuedouble <= DBL_MAX;
}

int SproutSyncInputJsonSafeInteger(const cJSON *item)
{
    double value;
    if (!IsFiniteNumber(item)) return 0;
    value = item->valuedouble;
    return value >= 0.0 && value <= INPUT_SAFE_INTEGER_MAX && (double)(uint64_t)value == value;
}

int SproutSyncInputJsonCopyNonblank(char *target, size_t capacity, const cJSON *item)
{
    size_t length;
    if (!cJSON_IsString(item) || !HasNonblankText(item->valuestring)) return 0;
    length = strlen(item->valuestring);
    if (length >= capacity) return 0;
    (void)memcpy(target, item->valuestring, length + 1U);
    return 1;
}

cJSON *SproutSyncInputJsonParse(const char *payload, size_t length)
{
    char json[SPROUTSYNC_INPUT_PAYLOAD_MAX + 1U];
    const char *parse_end = NULL;
    cJSON *root;

    if (payload == NULL || length == 0U || length > SPROUTSYNC_INPUT_PAYLOAD_MAX ||
        memchr(payload, '\0', length) != NULL || !CheckJsonLexemes(payload, length)) return NULL;
    (void)memcpy(json, payload, length);
    json[length] = '\0';
    root = cJSON_ParseWithLengthOpts(json, length + 1U, &parse_end, 1);
    if (root != NULL && (parse_end != json + length || !HasUniqueKeys(root))) {
        cJSON_Delete(root);
        return NULL;
    }
    return root;
}

/** quality 的键允许扩展，但键不能全空白，值只能使用契约枚举。 */
static int CheckQuality(const cJSON *quality)
{
    static const char *const values[] = {"ok", "stale", "invalid", "not_installed", "calibrating"};
    const cJSON *child;
    if (quality == NULL) return 1;
    if (!cJSON_IsObject(quality) || quality->child == NULL) return 0;
    for (child = quality->child; child != NULL; child = child->next) {
        if (!HasNonblankText(child->string) || !IsOneOf(child, values, sizeof(values) / sizeof(values[0]))) return 0;
    }
    return 1;
}

static int ReadCover(const cJSON *data, SproutSyncInputMessage *message)
{
    const cJSON *cover = Field(data, "coverState");
    if (cover == NULL) return 1;
    message->cover_present = 1;
    if (IsText(cover, "UNKNOWN")) message->cover_state = SPROUTSYNC_COVER_UNKNOWN;
    else if (IsText(cover, "OPEN")) message->cover_state = SPROUTSYNC_COVER_OPEN;
    else if (IsText(cover, "CLOSED")) message->cover_state = SPROUTSYNC_COVER_CLOSED;
    else return 0;
    return 1;
}

/** 校验完整 telemetryData 字段集合，并要求发送节点的测量字段存在。 */
static int ReadTelemetry(const cJSON *data, const cJSON *quality, SproutSyncInputMessage *message)
{
    static const char *const names[] = {"lux", "soilRaw", "soilMoisturePct", "temperatureC",
        "humidityPct", "feedbackLux", "pitchDeg", "rollDeg"};
    static const char *const quality_names[] = {"lux", "soil", "soil", "air", "air", "feedbackLux", "imu", "imu"};
    int environment_present = 0;
    if (quality == NULL || !SproutSyncInputJsonOnlyFields(data, names, sizeof(names) / sizeof(names[0]))) return 0;
    for (size_t i = 0; i < sizeof(names) / sizeof(names[0]); ++i) {
        const cJSON *item = Field(data, names[i]);
        if (item == NULL) continue;
        if (i < 5U) environment_present = 1;
        if (cJSON_IsNull(item)) {
            if (Field(quality, quality_names[i]) == NULL) return 0;
        } else {
            if (!IsFiniteNumber(item)) return 0;
            if (i == 1U && !SproutSyncInputJsonSafeInteger(item)) return 0;
            if ((i == 0U || i == 2U || i == 4U || i == 5U) && item->valuedouble < 0.0) return 0;
            if ((i == 2U || i == 4U) && item->valuedouble > 100.0) return 0;
        }
        if (i == 0U) {
            message->lux_present = 1;
            if (IsFiniteNumber(item)) message->lux = item->valuedouble;
            message->lux_valid = IsFiniteNumber(item) && message->lux_quality_ok;
        } else if (i == 1U) {
            message->soil_raw_present = 1;
            if (SproutSyncInputJsonSafeInteger(item)) {
                message->soil_raw = (uint64_t)item->valuedouble;
                message->soil_raw_valid = message->soil_quality_ok || message->soil_calibrating;
            }
        } else if (i == 2U) {
            message->soil_pct_present = 1;
            if (IsFiniteNumber(item)) message->soil_moisture_pct = item->valuedouble;
            message->soil_pct_valid = IsFiniteNumber(item) && message->soil_quality_ok;
        }
    }
    if (message->kind == SPROUTSYNC_INPUT_A_TELEMETRY) return environment_present;

    const cJSON *pitch = Field(data, "pitchDeg");
    const cJSON *roll = Field(data, "rollDeg");
    message->pitch_valid = message->imu_valid && cJSON_IsNumber(pitch);
    message->roll_valid = message->imu_valid && cJSON_IsNumber(roll);
    if (message->pitch_valid) message->pitch_deg = pitch->valuedouble;
    if (message->roll_valid) message->roll_deg = roll->valuedouble;
    return pitch != NULL || roll != NULL;
}

static int ReadState(const cJSON *data, const cJSON *quality, SproutSyncInputMessage *message)
{
    static const char *const names[] = {"safetyMode", "pumpMode", "lightOn", "coverState", "faultCode"};
    static const char *const safety_values[] = {"INIT", "NORMAL", "MAINT", "FAULT"};
    static const char *const pump_values[] = {"IDLE", "RUNNING", "COOLDOWN"};
    const cJSON *item;
    if (!SproutSyncInputJsonOnlyFields(data, names, sizeof(names) / sizeof(names[0])) || !ReadCover(data, message)) return 0;
    if (message->cover_present && quality == NULL) return 0;
    item = Field(data, "safetyMode");
    if (item != NULL && !IsOneOf(item, safety_values, sizeof(safety_values) / sizeof(safety_values[0]))) return 0;
    item = Field(data, "pumpMode");
    if (item != NULL && !IsOneOf(item, pump_values, sizeof(pump_values) / sizeof(pump_values[0]))) return 0;
    item = Field(data, "lightOn");
    if (item != NULL && !cJSON_IsBool(item)) return 0;
    item = Field(data, "faultCode");
    message->pot_tipped = IsText(item, "POT_TIPPED");
    message->pot_upright = message->imu_valid && IsText(Field(quality, "potTilt"), "ok") &&
        IsText(Field(data, "safetyMode"), "NORMAL") && IsText(item, "NONE") &&
        message->cover_present && message->cover_state != SPROUTSYNC_COVER_OPEN;
    return item == NULL || (cJSON_IsString(item) && HasNonblankText(item->valuestring));
}

static int ReadEvent(const cJSON *data, const cJSON *quality, SproutSyncInputMessage *message)
{
    static const char *const names[] = {"eventCode", "coverState", "faultCode", "pitchDeg", "rollDeg"};
    const cJSON *pitch = Field(data, "pitchDeg");
    const cJSON *roll = Field(data, "rollDeg");
    const cJSON *fault = Field(data, "faultCode");
    if (!SproutSyncInputJsonOnlyFields(data, names, sizeof(names) / sizeof(names[0])) ||
        !SproutSyncInputJsonCopyNonblank(message->event_code, sizeof(message->event_code), Field(data, "eventCode")) ||
        !ReadCover(data, message)) return 0;
    if ((message->cover_present || pitch != NULL || roll != NULL) && quality == NULL) return 0;
    if ((pitch != NULL && !IsFiniteNumber(pitch)) || (roll != NULL && !IsFiniteNumber(roll))) return 0;
    return fault == NULL || (cJSON_IsString(fault) && HasNonblankText(fault->valuestring));
}

int SproutSyncInputParse(const char *topic, const char *payload,
    size_t payload_length, SproutSyncInputMessage *out)
{
    static const char *const envelope_names[] = {"schemaVersion", "kind", "senderId", "data",
        "bootId", "seq", "uptimeMs", "source", "quality"};
    SproutSyncInputMessage candidate = {0};
    const char *kind;
    const char *sender;
    const cJSON *data;
    const cJSON *quality;
    const cJSON *seq;
    const cJSON *uptime;
    cJSON *root = NULL;
    size_t topic_length = 0;
    int valid = 0;

    if (out == NULL) return -1;
    (void)memset(out, 0, sizeof(*out));
    if (topic == NULL || payload == NULL || payload_length == 0U || payload_length > SPROUTSYNC_INPUT_PAYLOAD_MAX) return -1;
    while (topic_length <= SPROUTSYNC_INPUT_TOPIC_MAX && topic[topic_length] != '\0') ++topic_length;
    if (topic_length > SPROUTSYNC_INPUT_TOPIC_MAX) return -1;
    if (strcmp(topic, "sproutsync/v1/telemetry/A") == 0) {
        candidate.kind = SPROUTSYNC_INPUT_A_TELEMETRY; kind = "telemetry"; sender = "A";
    } else if (strcmp(topic, SPROUTSYNC_INPUT_C_TELEMETRY_TOPIC) == 0) {
        candidate.kind = SPROUTSYNC_INPUT_C_TELEMETRY; kind = "telemetry"; sender = "C";
    } else if (strcmp(topic, "sproutsync/v1/state/C") == 0) {
        candidate.kind = SPROUTSYNC_INPUT_C_STATE; kind = "state"; sender = "C";
    } else if (strcmp(topic, "sproutsync/v1/event/C") == 0) {
        candidate.kind = SPROUTSYNC_INPUT_C_EVENT; kind = "event"; sender = "C";
    } else {
        return -1;
    }
    root = SproutSyncInputJsonParse(payload, payload_length);
    if (root == NULL) return -1;
    if (!SproutSyncInputJsonOnlyFields(root, envelope_names, sizeof(envelope_names) / sizeof(envelope_names[0]))) goto cleanup;
    if (!IsFiniteNumber(Field(root, "schemaVersion")) || Field(root, "schemaVersion")->valuedouble != 1.0 ||
        !IsText(Field(root, "kind"), kind) || !IsText(Field(root, "senderId"), sender) ||
        !SproutSyncInputJsonCopyNonblank(candidate.boot_id, sizeof(candidate.boot_id), Field(root, "bootId"))) goto cleanup;
    seq = Field(root, "seq"); uptime = Field(root, "uptimeMs");
    if (!SproutSyncInputJsonSafeInteger(seq) || !SproutSyncInputJsonSafeInteger(uptime)) goto cleanup;
    candidate.seq = (uint64_t)seq->valuedouble;
    candidate.uptime_ms = (uint64_t)uptime->valuedouble;
    if (IsText(Field(root, "source"), "REAL")) candidate.source = SPROUTSYNC_INPUT_REAL;
    else if (IsText(Field(root, "source"), "SIM")) candidate.source = SPROUTSYNC_INPUT_SIM;
    else goto cleanup;
    data = Field(root, "data"); quality = Field(root, "quality");
    if (!cJSON_IsObject(data) || data->child == NULL || !CheckQuality(quality)) goto cleanup;
    candidate.lux_quality_present = Field(quality, "lux") != NULL;
    candidate.lux_quality_ok = IsText(Field(quality, "lux"), "ok");
    candidate.soil_quality_present = Field(quality, "soil") != NULL;
    candidate.soil_quality_ok = IsText(Field(quality, "soil"), "ok");
    candidate.soil_calibrating = IsText(Field(quality, "soil"), "calibrating");
    candidate.imu_quality_present = Field(quality, "imu") != NULL;
    candidate.imu_valid = IsText(Field(quality, "imu"), "ok");
    if (candidate.kind == SPROUTSYNC_INPUT_A_TELEMETRY || candidate.kind == SPROUTSYNC_INPUT_C_TELEMETRY) {
        valid = ReadTelemetry(data, quality, &candidate);
    }
    else if (candidate.kind == SPROUTSYNC_INPUT_C_STATE) valid = ReadState(data, quality, &candidate);
    else valid = ReadEvent(data, quality, &candidate);
    if (valid) *out = candidate;
cleanup:
    cJSON_Delete(root);
    return valid ? 0 : -1;
}
