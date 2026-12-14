/**
 * @file sproutsync_node.c
 * @brief B 节点的输入观察钩子和 A/C Topic 订阅。
 */
#include <stdio.h>
#include "MQTTClient.h"
#include "sproutsync_input_protocol.h"
#include "sproutsync_inputs.h"
#include "sproutsync_mqtt.h"
#include "sproutsync_node_hooks.h"
#include "sproutsync_protocol.h"

#if defined(SPROUTSYNC_NODE_PROFILE_B)
#include "sproutsync_bh1750.h"

int SproutSyncNodeHardwareInit(void)
{
    return SproutSyncBh1750Init();
}

int SproutSyncNodePublishCycle(SproutSyncMqtt *mqtt, const char *boot_id,
    uint64_t *seq, uint64_t uptime_ms)
{
    float lux = 0.0f;
    int valid = (SproutSyncBh1750Read(&lux) == 0);
    return SproutSyncMqttPublishTelemetry(mqtt, boot_id, (*seq)++, uptime_ms, valid, lux);
}

#define SPROUTSYNC_TOPIC_SCAN_MAX 64U

static void SproutSyncMessageArrived(MessageData *data)
{
    const char *topic;
    size_t topic_length;
    int rc;
    if (data == NULL || data->topicName == NULL || data->message == NULL) return;
    if (data->topicName->cstring != NULL) {
        topic = data->topicName->cstring;
        topic_length = 0;
        while (topic_length < SPROUTSYNC_TOPIC_SCAN_MAX && topic[topic_length] != '\0') ++topic_length;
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

int SproutSyncNodeStart(void)
{
    return SproutSyncInputsStart();
}

int SproutSyncNodeSubscribeInputs(SproutSyncMqtt *mqtt)
{
    static const struct { const char *topic; enum QoS qos; } subscriptions[] = {
        {"sproutsync/v1/telemetry/A", QOS0},
        {"sproutsync/v1/state/C", QOS1},
        {"sproutsync/v1/event/C", QOS1},
        {SPROUTSYNC_INPUT_C_TELEMETRY_TOPIC, QOS0},
    };
    if (mqtt == NULL) return -1;
    for (size_t i = 0; i < sizeof(subscriptions) / sizeof(subscriptions[0]); ++i) {
        MQTTSubackData result = {SUBFAIL};
        int rc = MQTTSubscribeWithResults(&mqtt->client, subscriptions[i].topic,
            subscriptions[i].qos, SproutSyncMessageArrived, &result);
        if (rc != 0 || result.grantedQoS != subscriptions[i].qos) {
            printf("[SproutSync][MQTT] subscribe failed topic=%s rc=%d requested=%d granted=%d\r\n",
                subscriptions[i].topic, rc, (int)subscriptions[i].qos, (int)result.grantedQoS);
            return -1;
        }
        printf("[SproutSync][MQTT] subscribed topic=%s granted=%d\r\n",
            subscriptions[i].topic, (int)result.grantedQoS);
    }
    return 0;
}

void SproutSyncNodeMqttDisconnected(void)
{
    SproutSyncInputsInvalidate();
}
#endif
