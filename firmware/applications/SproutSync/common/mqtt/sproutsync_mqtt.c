/**
 * @file sproutsync_mqtt.c
 * @brief Paho MQTT 3.1.1 连接、订阅扩展和遥测编码器。
 *
 * 本模块只负责公共 MQTT 传输和遥测编码；具体节点是否订阅其他 Topic，交给
 * nodes/ 下的节点钩子决定。周期遥测使用 QoS 0、retained=false，符合 v0.6
 * 的传输建议；command Topic 仍由节点安全策略单独决定。
 */
#include <stdio.h>
#include <string.h>

#include "cJSON.h"
#include "MQTTClient.h"
#include "MQTTConnect.h"

#include "sproutsync_private_config.h"
#include "sproutsync_protocol.h"
#include "sproutsync_mqtt.h"

/** 判断可选凭据是否至少包含一个字符。 */
static int HasText(const char *value)
{
    return value != NULL && value[0] != '\0';
}

/**
 * 建立 TCP、初始化 Paho，并完成 MQTT 3.1.1 CONNECT 交互。
 *
 * @return 收到 CONNACK 时返回 0；DNS、TCP 或 CONNECT 失败时返回 -1。
 */
int SproutSyncMqttConnect(SproutSyncMqtt *mqtt)
{
    MQTTPacket_connectData options = MQTTPacket_connectData_initializer;
    MQTTString client_id = MQTTString_initializer;
    int rc;

    if (mqtt == NULL) {
        return -1;
    }

    (void)memset(mqtt, 0, sizeof(*mqtt));
    NetworkInit(&mqtt->network);

    rc = NetworkConnect(
        &mqtt->network,
        SPROUTSYNC_BROKER_HOST,
        SPROUTSYNC_BROKER_PORT);
    if (rc != 0) {
        printf("[SproutSync][MQTT] TCP connect failed=%d\r\n", rc);
        return -1;
    }

    MQTTClientInit(
        &mqtt->client,
        &mqtt->network,
        3000,
        mqtt->send_buffer,
        sizeof(mqtt->send_buffer),
        mqtt->read_buffer,
        sizeof(mqtt->read_buffer));

    client_id.cstring = SPROUTSYNC_MQTT_CLIENT_ID;
    options.clientID = client_id;
    options.MQTTVersion = 4;
    options.keepAliveInterval = 60;
    options.cleansession = 1;
    options.willFlag = 0;

    if (HasText(SPROUTSYNC_MQTT_USERNAME)) {
        options.username.cstring = SPROUTSYNC_MQTT_USERNAME;
    }
    if (HasText(SPROUTSYNC_MQTT_PASSWORD)) {
        options.password.cstring = SPROUTSYNC_MQTT_PASSWORD;
    }

    rc = MQTTConnect(&mqtt->client, &options);
    if (rc != 0) {
        printf("[SproutSync][MQTT] MQTTConnect failed=%d\r\n", rc);
        NetworkDisconnect(&mqtt->network);
        return -1;
    }

    if (SproutSyncMqttSubscribeInputs(mqtt) != 0) {
        printf("[SproutSync][MQTT] input subscription failed\r\n");
        SproutSyncNodeMqttDisconnected();
        (void)MQTTDisconnect(&mqtt->client);
        NetworkDisconnect(&mqtt->network);
        return -1;
    }

    mqtt->connected = 1;
    printf("[SproutSync][MQTT] connected host=%s port=%d\r\n",
        SPROUTSYNC_BROKER_HOST, SPROUTSYNC_BROKER_PORT);
    return 0;
}

/**
 * 调用当前节点的订阅扩展。
 *
 * A 当前没有输入订阅，B 注册 A/C 观察和 command/B；C 的订阅由 C 节点实现。
 */
int SproutSyncMqttSubscribeInputs(SproutSyncMqtt *mqtt)
{
    return SproutSyncNodeSubscribeInputs(mqtt);
}

/** 连接存在时关闭 MQTT 会话和 TCP socket。 */
void SproutSyncMqttDisconnect(SproutSyncMqtt *mqtt)
{
    SproutSyncNodeMqttDisconnected();
    if (mqtt == NULL || !mqtt->connected) {
        return;
    }

    (void)MQTTDisconnect(&mqtt->client);
    NetworkDisconnect(&mqtt->network);
    mqtt->connected = 0;
    printf("[SproutSync][MQTT] disconnected\r\n");
}

/** 让 Paho 处理 keep-alive，并检测连接是否断开。 */
int SproutSyncMqttYield(SproutSyncMqtt *mqtt, int timeout_ms)
{
    if (mqtt == NULL || !mqtt->connected) {
        return -1;
    }
    return MQTTYield(&mqtt->client, timeout_ms);
}

int SproutSyncMqttPublishPayload(SproutSyncMqtt *mqtt, const char *topic,
    enum QoS qos, const char *payload)
{
    MQTTMessage message = {0};
    size_t length = 0;
    int rc;
    int telemetry;

    if (mqtt == NULL || !mqtt->connected || topic == NULL || payload == NULL) return -1;
    telemetry = strcmp(topic, "sproutsync/v1/telemetry/" SPROUTSYNC_NODE_ID) == 0;
    if (!telemetry && strcmp(topic, "sproutsync/v1/state/" SPROUTSYNC_NODE_ID) != 0 &&
#if defined(SPROUTSYNC_NODE_PROFILE_B)
        strcmp(topic, "sproutsync/v1/ack/" SPROUTSYNC_NODE_ID) != 0 &&
#endif
        strcmp(topic, "sproutsync/v1/event/" SPROUTSYNC_NODE_ID) != 0) return -1;
    if (qos != (telemetry ? QOS0 : QOS1)) return -1;
    while (length <= 768U && payload[length] != '\0') ++length;
    if (length == 0U || length > 768U) return -1;
    message.qos = qos;
    message.retained = 0;
    message.dup = 0;
    message.payload = (void *)payload;
    message.payloadlen = length;
    rc = MQTTPublish(&mqtt->client, topic, &message);
    /* 串口只打印有界摘要；完整 JSON 由 Broker/后端记录，避免 SDK printf 截断。 */
    printf("[SproutSync][MQTT] publish topic=%s rc=%d qos=%d bytes=%u\r\n",
        topic, rc, (int)qos, (unsigned int)length);
    return rc;
}

#if defined(SPROUTSYNC_NODE_PROFILE_A) || defined(SPROUTSYNC_NODE_PROFILE_B)
/**
 * 构造 v1 遥测信封并发布到当前编译角色的 telemetry Topic。
 *
 * 传感器读取失败仍然属于 REAL 来源的样本：当前角色的数据字段变为 null，
 * 对应质量字段变为 invalid，使接收端能够区分传感器故障和模拟测量。
 */
int SproutSyncMqttPublishTelemetry(
    SproutSyncMqtt *mqtt,
    const char *boot_id,
    uint64_t seq,
    uint64_t uptime_ms,
    int lux_valid,
    float lux)
{
    cJSON *root = NULL;
    cJSON *quality = NULL;
    cJSON *data = NULL;
    char *payload = NULL;
    int rc = -1;

    if (mqtt == NULL || !mqtt->connected || boot_id == NULL) {
        return -1;
    }

    root = cJSON_CreateObject();
    quality = cJSON_CreateObject();
    data = cJSON_CreateObject();
    if (root == NULL || quality == NULL || data == NULL) {
        goto cleanup;
    }

    cJSON_AddNumberToObject(root, SPROUTSYNC_FIELD_SCHEMA_VERSION, SPROUTSYNC_SCHEMA_VERSION);
    cJSON_AddStringToObject(root, SPROUTSYNC_FIELD_KIND, SPROUTSYNC_KIND_TELEMETRY);
    cJSON_AddStringToObject(root, SPROUTSYNC_FIELD_SENDER_ID, SPROUTSYNC_NODE_ID);
    cJSON_AddStringToObject(root, SPROUTSYNC_FIELD_BOOT_ID, boot_id);
    cJSON_AddNumberToObject(root, SPROUTSYNC_FIELD_SEQ, (double)seq);
    cJSON_AddNumberToObject(root, SPROUTSYNC_FIELD_UPTIME_MS, (double)uptime_ms);
    cJSON_AddStringToObject(root, SPROUTSYNC_FIELD_SOURCE, SPROUTSYNC_SOURCE_REAL);
    cJSON_AddItemToObject(root, SPROUTSYNC_FIELD_QUALITY, quality);
    cJSON_AddItemToObject(root, SPROUTSYNC_FIELD_DATA, data);

    cJSON_AddStringToObject(
        quality,
        SPROUTSYNC_QUALITY_FIELD,
        lux_valid ? SPROUTSYNC_QUALITY_OK : SPROUTSYNC_QUALITY_INVALID);
    if (lux_valid) {
        cJSON_AddNumberToObject(data, SPROUTSYNC_DATA_FIELD, lux);
    } else {
        cJSON_AddNullToObject(data, SPROUTSYNC_DATA_FIELD);
    }

    payload = cJSON_PrintUnformatted(root);
    if (payload == NULL) {
        goto cleanup;
    }

    rc = SproutSyncMqttPublishPayload(mqtt, SPROUTSYNC_TELEMETRY_TOPIC, QOS0, payload);

cleanup:
    if (payload != NULL) {
        cJSON_free(payload);
    }
    if (root != NULL) {
        cJSON_Delete(root);
    }
    return rc;
}
#endif
