/**
 * @file sproutsync_mqtt.c
 * @brief Paho MQTT 3.1.1 连接和遥测编码器。
 *
 * 本模块负责当前编译角色的遥测路径，B 角色刻意不订阅 command/B，并使用 QoS 0、
 * retained=false，符合 v0.6 对周期遥测的传输建议。
 */
#include <stdio.h>
#include <string.h>

#include "cJSON.h"
#include "MQTTClient.h"
#include "MQTTConnect.h"

#include "sproutsync_private_config.h"
#include "sproutsync_protocol.h"
#include "sproutsync_mqtt.h"
#include "sproutsync_inputs.h"

/** 判断可选凭据是否至少包含一个字符。 */
static int HasText(const char *value)
{
    return value != NULL && value[0] != '\0';
}

#if defined(SPROUTSYNC_NODE_PROFILE_B)
#define SPROUTSYNC_TOPIC_SCAN_MAX 64U

/**
 * 将 B 收到的 A/C 消息非阻塞复制到有界队列。
 *
 * JSON 解析与观察状态更新在工作任务完成。消息超长时整帧拒收，不能把
 * 截断后的预览当作原始 JSON。日志出现 RX 不等于已经通过解析或安全许可。
 */
static void SproutSyncMessageArrived(MessageData *data)
{
    const char *topic;
    size_t topic_length;
    int rc;

    if (data == NULL || data->topicName == NULL || data->message == NULL) {
        return;
    }

    if (data->topicName->cstring != NULL) {
        topic = data->topicName->cstring;
        topic_length = 0;
        while (topic_length < SPROUTSYNC_TOPIC_SCAN_MAX && topic[topic_length] != '\0') {
            ++topic_length;
        }
    } else {
        if (data->topicName->lenstring.len < 0 ||
            (data->topicName->lenstring.len > 0 && data->topicName->lenstring.data == NULL)) {
            printf("[SproutSync][MQTT][RX] invalid Topic buffer\r\n");
            return;
        }
        topic = data->topicName->lenstring.data;
        topic_length = (size_t)data->topicName->lenstring.len;
    }
    if (data->message->payloadlen > 0U && data->message->payload == NULL) {
        printf("[SproutSync][MQTT][RX] invalid payload buffer\r\n");
        return;
    }

    rc = SproutSyncInputsEnqueue(topic, topic_length, (const char *)data->message->payload,
        data->message->payloadlen, (int)data->message->qos,
        (int)data->message->retained, (int)data->message->dup);
    printf("[SproutSync][MQTT][RX] queue=%s qos=%d retain=%u dup=%u\r\n",
        rc == 0 ? "accepted" : "rejected", (int)data->message->qos,
        (unsigned int)data->message->retained, (unsigned int)data->message->dup);
}
#endif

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
 * 订阅 B 在 M1 多板接收阶段需要观察的 Topic。
 *
 * `command/B` 暂时不订阅，避免在执行器安全规则评审完成前接收远程命令。
 */
int SproutSyncMqttSubscribeInputs(SproutSyncMqtt *mqtt)
{
#if !defined(SPROUTSYNC_NODE_PROFILE_B)
    (void)mqtt;
    return 0;
#else
    static const struct {
        const char *topic;
        enum QoS qos;
    } subscriptions[] = {
        {"sproutsync/v1/telemetry/A", QOS0},
        {"sproutsync/v1/state/C", QOS1},
        {"sproutsync/v1/event/C", QOS1},
    };

    if (mqtt == NULL) {
        return -1;
    }

    for (size_t i = 0; i < sizeof(subscriptions) / sizeof(subscriptions[0]); ++i) {
        MQTTSubackData result = {SUBFAIL};
        int rc = MQTTSubscribeWithResults(
            &mqtt->client,
            subscriptions[i].topic,
            subscriptions[i].qos,
            SproutSyncMessageArrived,
            &result);
        /* 固定 SDK 的 Paho 在 SUBACK=0x80 时也可能返回 rc=0，必须核对授权值。 */
        if (rc != 0 || result.grantedQoS != subscriptions[i].qos) {
            printf("[SproutSync][MQTT] subscribe failed topic=%s rc=%d requested=%d granted=%d\r\n",
                subscriptions[i].topic, rc, (int)subscriptions[i].qos, (int)result.grantedQoS);
            return -1;
        }
        printf("[SproutSync][MQTT] subscribed topic=%s granted=%d\r\n",
            subscriptions[i].topic, (int)result.grantedQoS);
    }

    return 0;
#endif
}

/** 连接存在时关闭 MQTT 会话和 TCP socket。 */
void SproutSyncMqttDisconnect(SproutSyncMqtt *mqtt)
{
#if defined(SPROUTSYNC_NODE_PROFILE_B)
    SproutSyncInputsInvalidate();
#endif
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
    MQTTMessage message = {0};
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

    message.qos = QOS0;
    message.retained = 0;
    message.dup = 0;
    message.payload = payload;
    message.payloadlen = strlen(payload);

    rc = MQTTPublish(&mqtt->client, SPROUTSYNC_TELEMETRY_TOPIC, &message);
    printf("[SproutSync][MQTT] publish topic=%s rc=%d payload=%s\r\n",
        SPROUTSYNC_TELEMETRY_TOPIC, rc, payload);

cleanup:
    if (payload != NULL) {
        cJSON_free(payload);
    }
    if (root != NULL) {
        cJSON_Delete(root);
    }
    return rc;
}
