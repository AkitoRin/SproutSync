/**
 * @file test_input_protocol.c
 * @brief 以真实 SDK cJSON 和生产输入解析器校验一个离线 JSON 文件。
 *
 * 用法：input-protocol.exe <Topic> <payload 文件>。
 * 返回 0 表示接受，2 表示拒绝，3 表示解析器违反失败清零约定。
 * 此工具不建立 MQTT 连接，不访问硬件，也不证明 REAL 数据来源。
 */
#include <stdio.h>
#include <string.h>

#include "cJSON.h"
#include "sproutsync_input_protocol.h"

int main(int argc, char **argv)
{
    char payload[SPROUTSYNC_INPUT_PAYLOAD_MAX + 1U];
    SproutSyncInputMessage message;
    SproutSyncInputMessage empty;
    cJSON *output;
    char *encoded;
    char integer_text[32];
    FILE *input;
    size_t length;

    if (argc != 3 || (input = fopen(argv[2], "rb")) == NULL) return 2;
    length = fread(payload, 1U, sizeof(payload), input);
    if (ferror(input)) { (void)fclose(input); return 2; }
    (void)fclose(input);
    (void)memset(&message, 0x5a, sizeof(message));
    if (SproutSyncInputParse(argv[1], payload, length, &message) != 0) {
        (void)memset(&empty, 0, sizeof(empty));
        if (memcmp(&empty, &message, sizeof(empty)) != 0) return 3;
        puts("REJECT");
        return 2;
    }
    output = cJSON_CreateObject();
    if (output == NULL) return 2;
    (void)cJSON_AddNumberToObject(output, "kind", message.kind);
    (void)cJSON_AddNumberToObject(output, "source", message.source);
    (void)cJSON_AddStringToObject(output, "bootId", message.boot_id);
    /* 旧版 cJSON 的浮点打印会缩短有效位，测试工具直接输出已验证整数。 */
    (void)snprintf(integer_text, sizeof(integer_text), "%llu", (unsigned long long)message.seq);
    (void)cJSON_AddRawToObject(output, "seq", integer_text);
    (void)snprintf(integer_text, sizeof(integer_text), "%llu", (unsigned long long)message.uptime_ms);
    (void)cJSON_AddRawToObject(output, "uptimeMs", integer_text);
    (void)cJSON_AddNumberToObject(output, "luxPresent", message.lux_present);
    (void)cJSON_AddNumberToObject(output, "luxValid", message.lux_valid);
    (void)cJSON_AddNumberToObject(output, "luxQualityPresent", message.lux_quality_present);
    (void)cJSON_AddNumberToObject(output, "luxQualityOk", message.lux_quality_ok);
    (void)cJSON_AddNumberToObject(output, "lux", message.lux);
    (void)cJSON_AddNumberToObject(output, "soilRawPresent", message.soil_raw_present);
    (void)cJSON_AddNumberToObject(output, "soilRawValid", message.soil_raw_valid);
    (void)snprintf(integer_text, sizeof(integer_text), "%llu", (unsigned long long)message.soil_raw);
    (void)cJSON_AddRawToObject(output, "soilRaw", integer_text);
    (void)cJSON_AddNumberToObject(output, "soilPctPresent", message.soil_pct_present);
    (void)cJSON_AddNumberToObject(output, "soilPctValid", message.soil_pct_valid);
    (void)cJSON_AddNumberToObject(output, "soilMoisturePct", message.soil_moisture_pct);
    (void)cJSON_AddNumberToObject(output, "soilQualityPresent", message.soil_quality_present);
    (void)cJSON_AddNumberToObject(output, "soilQualityOk", message.soil_quality_ok);
    (void)cJSON_AddNumberToObject(output, "soilCalibrating", message.soil_calibrating);
    (void)cJSON_AddNumberToObject(output, "coverPresent", message.cover_present);
    (void)cJSON_AddNumberToObject(output, "imuValid", message.imu_valid);
    (void)cJSON_AddNumberToObject(output, "imuQualityPresent", message.imu_quality_present);
    if (message.pitch_valid) (void)cJSON_AddNumberToObject(output, "pitchDeg", message.pitch_deg);
    else (void)cJSON_AddNullToObject(output, "pitchDeg");
    if (message.roll_valid) (void)cJSON_AddNumberToObject(output, "rollDeg", message.roll_deg);
    else (void)cJSON_AddNullToObject(output, "rollDeg");
    (void)cJSON_AddNumberToObject(output, "coverState", message.cover_state);
    (void)cJSON_AddStringToObject(output, "eventCode", message.event_code);
    encoded = cJSON_PrintUnformatted(output);
    if (encoded == NULL) { cJSON_Delete(output); return 2; }
    puts(encoded);
    cJSON_free(encoded);
    cJSON_Delete(output);
    return 0;
}
