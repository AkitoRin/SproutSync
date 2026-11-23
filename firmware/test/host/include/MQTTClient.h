/** 主机测试用的最小 Paho 接口替身；字段和签名按固定 SDK 核对，不实现网络。 */
#ifndef SPROUTSYNC_HOST_MQTT_CLIENT_H
#define SPROUTSYNC_HOST_MQTT_CLIENT_H
#include <stddef.h>

enum QoS {QOS0, QOS1, QOS2, SUBFAIL = 0x80};
typedef struct {int socket;} Network;
typedef struct {int isconnected;} MQTTClient;
typedef struct {
    char *cstring;
    struct {int len; char *data;} lenstring;
} MQTTString;
#define MQTTString_initializer {0}
typedef struct {
    enum QoS qos;
    unsigned char retained;
    unsigned char dup;
    unsigned short id;
    void *payload;
    size_t payloadlen;
} MQTTMessage;
typedef struct {MQTTMessage *message; MQTTString *topicName;} MessageData;
typedef struct {enum QoS grantedQoS;} MQTTSubackData;
typedef void (*messageHandler)(MessageData *);

void NetworkInit(Network *network);
int NetworkConnect(Network *network, const char *host, int port);
void NetworkDisconnect(Network *network);
void MQTTClientInit(MQTTClient *client, Network *network, unsigned int timeout,
    unsigned char *send, size_t send_size, unsigned char *receive, size_t receive_size);
int MQTTSubscribeWithResults(MQTTClient *client, const char *topic, enum QoS qos,
    messageHandler handler, MQTTSubackData *result);
int MQTTDisconnect(MQTTClient *client);
int MQTTYield(MQTTClient *client, int timeout);
int MQTTPublish(MQTTClient *client, const char *topic, MQTTMessage *message);
#endif
