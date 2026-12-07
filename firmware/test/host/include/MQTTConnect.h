/** 主机测试用的 CONNECT 参数声明，不负责协议序列化。 */
#ifndef SPROUTSYNC_HOST_MQTT_CONNECT_H
#define SPROUTSYNC_HOST_MQTT_CONNECT_H
#include "MQTTClient.h"
typedef struct {
    MQTTString clientID;
    int MQTTVersion;
    int keepAliveInterval;
    int cleansession;
    int willFlag;
    MQTTString username;
    MQTTString password;
} MQTTPacket_connectData;
#define MQTTPacket_connectData_initializer {0}
int MQTTConnect(MQTTClient *client, MQTTPacket_connectData *options);
#endif
