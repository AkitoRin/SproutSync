/**
 * @file test_mqtt.c
 * @brief 主机侧回归检查：订阅授权、A/B 角色编译和网络回调的入队边界。
 *
 * 测试直接编译生产源文件，以可控替身返回 SUBACK；不连接 Broker、不运行
 * LiteOS、不读取传感器，不能作为固件烧录或业务状态接纳的 REAL 证据。
 */
#include <assert.h>
#include <limits.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static char last_log[2048];
static int HostPrintf(const char *format, ...);
#define printf HostPrintf
#include "../../applications/SproutSync/common/mqtt/sproutsync_mqtt.c"
#if defined(SPROUTSYNC_NODE_PROFILE_B)
#include "../../applications/SproutSync/nodes/B/sproutsync_node.c"
#elif defined(SPROUTSYNC_NODE_PROFILE_A)
#include "../../applications/SproutSync/nodes/A/sproutsync_node.c"
#endif
#undef printf

static int subscribe_count;
static int subscribe_failure_index = -1;
static int subscribe_failure_rc;
static enum QoS subscribe_failure_grant;
static enum QoS requested_qos[5];
static const char *requested_topics[5];
static messageHandler registered_handler;
static int disconnect_count;
static int network_disconnect_count;
static int allow_publish, publish_count, publish_rc;

int SproutSyncInputsStart(void) { return 0; }
int SproutSyncBh1750Init(void) { return 0; }
int SproutSyncBh1750Read(float *lux)
{
    if (lux != NULL) *lux = 12.5f;
    return 0;
}
#if defined(SPROUTSYNC_NODE_PROFILE_A)
int SproutSyncSoilAdcInit(void) { return 0; }
SproutSyncSoilStatus SproutSyncSoilAdcRead(SproutSyncSoilSample *sample)
{
    if (sample != NULL) {
        memset(sample, 0, sizeof(*sample));
        sample->status = SPROUTSYNC_SOIL_CALIBRATING;
        sample->raw = 1420U;
    }
    return SPROUTSYNC_SOIL_CALIBRATING;
}
const char *SproutSyncSoilQualityName(SproutSyncSoilStatus status)
{
    return status == SPROUTSYNC_SOIL_OK ? "ok" :
        status == SPROUTSYNC_SOIL_CALIBRATING ? "calibrating" :
        status == SPROUTSYNC_SOIL_NOT_INSTALLED ? "not_installed" : "invalid";
}
int SproutSyncSht30Init(void) { return 0; }
SproutSyncAirStatus SproutSyncSht30Read(SproutSyncAirSample *sample)
{
    if (sample != NULL) {
        memset(sample, 0, sizeof(*sample));
        sample->status = SPROUTSYNC_AIR_NOT_INSTALLED;
    }
    return SPROUTSYNC_AIR_NOT_INSTALLED;
}
const char *SproutSyncAirQualityName(SproutSyncAirStatus status)
{
    return status == SPROUTSYNC_AIR_OK ? "ok" :
        status == SPROUTSYNC_AIR_NOT_INSTALLED ? "not_installed" : "invalid";
}
#endif

#if defined(SPROUTSYNC_NODE_PROFILE_B)
/* 替身只验证回调转发边界；生产队列的并发与深拷贝由队列专项测试验证。 */
static int enqueue_count;
static int enqueue_result;
static int invalidate_count;
static const char *received_topic;
static const char *received_payload;
static size_t received_topic_length;
static size_t received_payload_length;
static int received_qos;
static int received_retained;
static int received_duplicate;
static char copied_topic[65];
static char copied_payload[513];

int SproutSyncInputsEnqueue(const char *topic, size_t topic_length, const char *payload,
    size_t payload_length, int qos, int retained, int duplicate)
{
    ++enqueue_count;
    received_topic = topic;
    received_topic_length = topic_length;
    received_payload = payload;
    received_payload_length = payload_length;
    received_qos = qos;
    received_retained = retained;
    received_duplicate = duplicate;

    /* 先核对长度再读内存：SIZE_MAX 只应到达此边界，不能驱动无界读取。 */
    if (enqueue_result != 0 || topic == NULL || payload == NULL || topic_length == 0U ||
        topic_length >= sizeof(copied_topic) || payload_length == 0U ||
        payload_length >= sizeof(copied_payload)) return -1;
    (void)memcpy(copied_topic, topic, topic_length);
    copied_topic[topic_length] = '\0';
    (void)memcpy(copied_payload, payload, payload_length);
    copied_payload[payload_length] = '\0';
    return 0;
}

void SproutSyncInputsInvalidate(void)
{
    ++invalidate_count;
}
#endif

static int HostPrintf(const char *format, ...)
{
    va_list arguments;
    int result;
    va_start(arguments, format);
    result = vsnprintf(last_log, sizeof(last_log), format, arguments);
    va_end(arguments);
    assert(result >= 0 && (size_t)result < sizeof(last_log));
    return result;
}

void NetworkInit(Network *network) {(void)network;}
int NetworkConnect(Network *network, const char *host, int port)
{(void)network; (void)host; (void)port; return 0;}
void NetworkDisconnect(Network *network)
{(void)network; ++network_disconnect_count;}
void MQTTClientInit(MQTTClient *client, Network *network, unsigned int timeout,
    unsigned char *send, size_t send_size, unsigned char *receive, size_t receive_size)
{(void)client; (void)network; (void)timeout; (void)send; (void)send_size; (void)receive; (void)receive_size;}
int MQTTConnect(MQTTClient *client, MQTTPacket_connectData *options)
{(void)client; assert(options->MQTTVersion == 4); return 0;}
int MQTTSubscribeWithResults(MQTTClient *client, const char *topic, enum QoS qos,
    messageHandler handler, MQTTSubackData *result)
{
    int index = subscribe_count++;
    (void)client;
    assert((size_t)index < sizeof(requested_topics) / sizeof(requested_topics[0]));
    requested_qos[index] = qos;
    requested_topics[index] = topic;
    registered_handler = handler;
    result->grantedQoS = index == subscribe_failure_index ? subscribe_failure_grant : qos;
    return index == subscribe_failure_index ? subscribe_failure_rc : 0;
}
int MQTTDisconnect(MQTTClient *client)
{(void)client; ++disconnect_count; return 0;}
int MQTTYield(MQTTClient *client, int timeout)
{(void)client; (void)timeout; return 0;}

/* 本测试不调用遥测编码。链接替身若意外执行，立即失败，不能假装完成编码验证。 */
cJSON *cJSON_CreateObject(void) {assert(!"Unexpected JSON encoding call"); return NULL;}
cJSON *cJSON_AddNumberToObject(cJSON *object, const char *name, double number)
{(void)object; (void)name; (void)number; assert(!"Unexpected JSON encoding call"); return NULL;}
cJSON *cJSON_AddStringToObject(cJSON *object, const char *name, const char *value)
{(void)object; (void)name; (void)value; assert(!"Unexpected JSON encoding call"); return NULL;}
cJSON *cJSON_AddNullToObject(cJSON *object, const char *name)
{(void)object; (void)name; assert(!"Unexpected JSON encoding call"); return NULL;}
cJSON *cJSON_AddObjectToObject(cJSON *object, const char *name)
{(void)object; (void)name; assert(!"Unexpected JSON encoding call"); return NULL;}
int cJSON_AddItemToObject(cJSON *object, const char *name, cJSON *item)
{(void)object; (void)name; (void)item; assert(!"Unexpected JSON encoding call"); return 0;}
char *cJSON_PrintUnformatted(const cJSON *object)
{(void)object; assert(!"Unexpected JSON encoding call"); return NULL;}
void cJSON_free(void *object) {(void)object; assert(!"Unexpected JSON encoding call");}
void cJSON_Delete(cJSON *object) {(void)object; assert(!"Unexpected JSON encoding call");}
int MQTTPublish(MQTTClient *client, const char *topic, MQTTMessage *message)
{
    (void)client; (void)topic;
    assert(allow_publish && message->retained == 0 && message->dup == 0);
    assert(message->payloadlen > 0U && message->payloadlen <= 768U);
    ++publish_count;
    return publish_rc;
}

static void TestPublishBoundary(void)
{
    SproutSyncMqtt mqtt = {0};
    int expected_publishes = 2;
    char oversized[770];
    memset(oversized, 'X', sizeof(oversized)); oversized[769] = '\0';
    mqtt.connected = 1;
    allow_publish = 1;
    assert(SproutSyncMqttPublishPayload(&mqtt, SPROUTSYNC_TELEMETRY_TOPIC, QOS0, "{}") == 0);
    assert(SproutSyncMqttPublishPayload(&mqtt, "sproutsync/v1/state/" SPROUTSYNC_NODE_ID, QOS1, "{}") == 0);
#if defined(SPROUTSYNC_NODE_PROFILE_B)
    assert(SproutSyncMqttPublishPayload(&mqtt, "sproutsync/v1/ack/B", QOS1, "{}") == 0);
    assert(SproutSyncMqttPublishPayload(&mqtt, "sproutsync/v1/ack/B", QOS0, "{}") == -1);
    ++expected_publishes;
#else
    assert(SproutSyncMqttPublishPayload(&mqtt, "sproutsync/v1/ack/A", QOS1, "{}") == -1);
    assert(SproutSyncMqttPublishPayload(&mqtt, "sproutsync/v1/ack/B", QOS1, "{}") == -1);
#endif
    assert(publish_count == expected_publishes);
    assert(SproutSyncMqttPublishPayload(&mqtt, "sproutsync/v1/command/B", QOS1, "{}") == -1);
    assert(SproutSyncMqttPublishPayload(&mqtt, "sproutsync/v1/state/C", QOS1, "{}") == -1);
    assert(SproutSyncMqttPublishPayload(&mqtt, SPROUTSYNC_TELEMETRY_TOPIC, QOS1, "{}") == -1);
    assert(SproutSyncMqttPublishPayload(&mqtt, SPROUTSYNC_TELEMETRY_TOPIC, QOS2, "{}") == -1);
    assert(SproutSyncMqttPublishPayload(&mqtt, SPROUTSYNC_TELEMETRY_TOPIC, QOS0, oversized) == -1);
    assert(SproutSyncMqttPublishPayload(&mqtt, SPROUTSYNC_TELEMETRY_TOPIC, QOS0, "") == -1);
    assert(publish_count == expected_publishes);
    publish_rc = -7;
    assert(SproutSyncMqttPublishPayload(&mqtt, SPROUTSYNC_TELEMETRY_TOPIC, QOS0, "{}") == -7);
    mqtt.connected = 0;
    assert(SproutSyncMqttPublishPayload(&mqtt, SPROUTSYNC_TELEMETRY_TOPIC, QOS0, "{}") == -1);
    assert(publish_count == expected_publishes + 1);
    allow_publish = 0;
}

#if defined(SPROUTSYNC_NODE_PROFILE_B)
static void ResetSubscriptions(void)
{
    subscribe_count = 0;
    subscribe_failure_index = -1;
    subscribe_failure_rc = 0;
    subscribe_failure_grant = SUBFAIL;
}

static void TestSuback(void)
{
    SproutSyncMqtt mqtt = {0};
    ResetSubscriptions();
    assert(SproutSyncMqttSubscribeInputs(NULL) == -1);
    assert(SproutSyncMqttSubscribeInputs(&mqtt) == 0);
    assert(subscribe_count == 5 && registered_handler != NULL);
    assert(requested_qos[0] == QOS0 && requested_qos[1] == QOS1 &&
        requested_qos[2] == QOS1 && requested_qos[3] == QOS0 && requested_qos[4] == QOS1);
    assert(strcmp(requested_topics[0], "sproutsync/v1/telemetry/A") == 0);
    assert(strcmp(requested_topics[1], "sproutsync/v1/state/C") == 0);
    assert(strcmp(requested_topics[2], "sproutsync/v1/event/C") == 0);
    assert(strcmp(requested_topics[3], "sproutsync/v1/telemetry/C") == 0);
    assert(strcmp(requested_topics[4], "sproutsync/v1/command/B") == 0);

    /* SDK 的 rc=0 不能覆盖 SUBACK 拒绝、降级或越界授权。 */
    const enum QoS grants[] = {SUBFAIL, QOS0, QOS2};
    for (size_t i = 0; i < sizeof(grants) / sizeof(grants[0]); ++i) {
        ResetSubscriptions();
        subscribe_failure_index = 1;
        subscribe_failure_grant = grants[i];
        assert(SproutSyncMqttSubscribeInputs(&mqtt) == -1);
    }
    ResetSubscriptions();
    subscribe_failure_index = 0;
    subscribe_failure_rc = -1;
    assert(SproutSyncMqttSubscribeInputs(&mqtt) == -1);

    ResetSubscriptions();
    subscribe_failure_index = 0;
    assert(SproutSyncMqttConnect(&mqtt) == -1);
    assert(mqtt.connected == 0 && disconnect_count == 1 && network_disconnect_count == 1);
}

static void TestCallbackBounds(void)
{
    MQTTString topic = MQTTString_initializer;
    MQTTMessage message = {0};
    MessageData incoming = {&message, &topic};
    char binary[] = {'A', '\0', '\n', '\r', 0x1b, 'B'};
    const char original_binary[] = {'A', '\0', '\n', '\r', 0x1b, 'B'};
    int previous_count;

    enqueue_result = 0;
    topic.cstring = "sproutsync/v1/state/C";
    topic.lenstring.len = -10;
    message.payload = binary;
    message.payloadlen = sizeof(binary);
    message.qos = QOS1;
    message.retained = 1;
    message.dup = 1;
    previous_count = enqueue_count;
    registered_handler(&incoming);
    assert(enqueue_count == previous_count + 1);
    assert(received_topic == topic.cstring && received_payload == binary);
    assert(received_topic_length == strlen(topic.cstring));
    assert(received_payload_length == sizeof(binary));
    assert(received_qos == 1 && received_retained == 1 && received_duplicate == 1);
    assert(strcmp(copied_topic, topic.cstring) == 0);
    assert(memcmp(copied_payload, original_binary, sizeof(original_binary)) == 0);
    assert(strstr(last_log, "queue=accepted qos=1 retain=1 dup=1") != NULL);
    assert(strstr(last_log, "payload=") == NULL && strstr(last_log, "topic=") == NULL);

    /* 网络缓冲区后续可被 Paho 复用；替身取得的原始字节不能已被日志清洗或截断。 */
    memset(binary, 'X', sizeof(binary));
    assert(memcmp(copied_payload, original_binary, sizeof(original_binary)) == 0);
    enqueue_result = -1;
    registered_handler(&incoming);
    assert(strstr(last_log, "queue=rejected qos=1 retain=1 dup=1") != NULL);
    enqueue_result = 0;

    /* lenstring 可以没有 NUL，回调必须转发明确长度，不能调用 strlen。 */
    char short_topic[] = {'t', 'o', 'p', 'i', 'c'};
    topic.cstring = NULL;
    topic.lenstring.data = short_topic;
    topic.lenstring.len = (int)sizeof(short_topic);
    registered_handler(&incoming);
    assert(received_topic == short_topic && received_topic_length == sizeof(short_topic));
    assert(memcmp(copied_topic, short_topic, sizeof(short_topic)) == 0);
    assert(strstr(last_log, "queue=accepted") != NULL);
    previous_count = enqueue_count;
    topic.lenstring.len = -1;
    registered_handler(&incoming);
    assert(enqueue_count == previous_count);
    assert(strstr(last_log, "invalid Topic buffer") != NULL);
    topic.lenstring.len = 1;
    topic.lenstring.data = NULL;
    registered_handler(&incoming);
    assert(enqueue_count == previous_count);
    assert(strstr(last_log, "invalid Topic buffer") != NULL);

    char long_topic[128];
    char long_payload[512];
    memset(long_topic, 'T', sizeof(long_topic));
    memset(long_payload, 'P', sizeof(long_payload));
    topic.lenstring.data = long_topic;
    topic.lenstring.len = INT_MAX;
    message.payload = long_payload;
    message.payloadlen = SIZE_MAX;
    registered_handler(&incoming);
    assert(enqueue_count == previous_count + 1);
    assert(received_topic == long_topic && received_topic_length == (size_t)INT_MAX);
    assert(received_payload == long_payload && received_payload_length == SIZE_MAX);
    assert(strstr(last_log, "queue=rejected qos=1 retain=1 dup=1") != NULL);

    topic.cstring = long_topic; /* 128 字节均可读，但 cstring 扫描上限必须是 64。 */
    registered_handler(&incoming);
    assert(received_topic_length == 64U && received_payload_length == SIZE_MAX);
    assert(strstr(last_log, "queue=rejected") != NULL);
    long_topic[64] = '\0';
    registered_handler(&incoming);
    assert(received_topic_length == 64U);
    long_topic[63] = '\0';
    registered_handler(&incoming);
    assert(received_topic_length == 63U);
    previous_count = enqueue_count;
    message.payload = NULL;
    message.payloadlen = 1;
    registered_handler(&incoming);
    assert(enqueue_count == previous_count);
    assert(strstr(last_log, "invalid payload buffer") != NULL);

    topic.cstring = NULL;
    topic.lenstring.data = NULL;
    topic.lenstring.len = 0;
    message.payloadlen = 0;
    registered_handler(&incoming);
    assert(enqueue_count == previous_count + 1);
    assert(received_topic == NULL && received_topic_length == 0U);
    assert(received_payload == NULL && received_payload_length == 0U);
    assert(strstr(last_log, "queue=rejected") != NULL);
    previous_count = enqueue_count;
    registered_handler(NULL);
    incoming.topicName = NULL;
    registered_handler(&incoming);
    incoming.topicName = &topic;
    incoming.message = NULL;
    registered_handler(&incoming);
    assert(enqueue_count == previous_count);
}

static void TestDisconnectInvalidates(void)
{
    SproutSyncMqtt mqtt = {0};
    int previous_disconnects = disconnect_count;
    int previous_network_disconnects = network_disconnect_count;
    int previous_invalidations = invalidate_count;
    SproutSyncMqttDisconnect(NULL);
    assert(invalidate_count == previous_invalidations + 1);
    SproutSyncMqttDisconnect(&mqtt);
    assert(invalidate_count == previous_invalidations + 2);
    assert(disconnect_count == previous_disconnects && network_disconnect_count == previous_network_disconnects);
    mqtt.connected = 1;
    SproutSyncMqttDisconnect(&mqtt);
    assert(invalidate_count == previous_invalidations + 3);
    assert(mqtt.connected == 0 && disconnect_count == previous_disconnects + 1);
    assert(network_disconnect_count == previous_network_disconnects + 1);
}
#endif

int main(void)
{
    TestPublishBoundary();
#if defined(SPROUTSYNC_NODE_PROFILE_B)
    assert(strcmp(SPROUTSYNC_NODE_ID, "B") == 0);
    assert(strcmp(SPROUTSYNC_DATA_FIELD, "feedbackLux") == 0);
    TestSuback();
    TestCallbackBounds();
    TestDisconnectInvalidates();
    puts("PASS B: SUBACK grants, QoS, bounded enqueue forwarding, invalidation, cleanup");
#else
    SproutSyncMqtt mqtt = {0};
    assert(strcmp(SPROUTSYNC_NODE_ID, "A") == 0);
    assert(strcmp(SPROUTSYNC_DATA_FIELD, "lux") == 0);
    assert(SproutSyncMqttSubscribeInputs(&mqtt) == 0);
    assert(subscribe_count == 0);
    assert(SproutSyncMqttConnect(&mqtt) == 0 && mqtt.connected == 1);
    SproutSyncMqttDisconnect(&mqtt);
    assert(mqtt.connected == 0 && disconnect_count == 1 && network_disconnect_count == 1);
    puts("PASS A: role fields, publish-only profile, warning-free compilation");
#endif
    return 0;
}
