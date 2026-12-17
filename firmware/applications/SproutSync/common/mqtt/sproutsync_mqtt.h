/**
 * @file sproutsync_mqtt.h
 * @brief 当前编译角色使用的 Paho MQTT 适配器。
 */
#ifndef SPROUTSYNC_MQTT_H
#define SPROUTSYNC_MQTT_H

#include <stdint.h>

#include "MQTTClient.h"

typedef struct {
    /** Paho 使用的 TCP socket 适配器。 */
    Network network;
    /** 当前连接对应的 Paho 客户端状态。 */
    MQTTClient client;
    /** 当前会话拥有的 MQTT 出站报文缓冲区。 */
    unsigned char send_buffer[1024];
    /** 当前会话拥有的 MQTT 入站报文缓冲区。 */
    unsigned char read_buffer[1024];
    /** 只有 MQTTConnect 成功后才为非零。 */
    int connected;
} SproutSyncMqtt;

/** 使用私有构建配置连接 MQTT 客户端。 */
int SproutSyncMqttConnect(SproutSyncMqtt *mqtt);
/** 让当前节点注册自己的输入订阅；没有订阅的节点返回 0。 */
int SproutSyncMqttSubscribeInputs(SproutSyncMqtt *mqtt);
/** 由 nodes/ 下当前节点实现的订阅扩展。 */
int SproutSyncNodeSubscribeInputs(SproutSyncMqtt *mqtt);
/** MQTT 断开时通知节点业务层清理自己的连接状态。 */
void SproutSyncNodeMqttDisconnected(void);
/** 连接存在时发送 MQTT DISCONNECT 并关闭 TCP socket。 */
void SproutSyncMqttDisconnect(SproutSyncMqtt *mqtt);
/** 在指定毫秒数内处理 Paho keep-alive 流量。 */
int SproutSyncMqttYield(SproutSyncMqtt *mqtt, int timeout_ms);
/**
 * 发布节点编码后的 JSON，固定 retain=false。
 *
 * 只允许当前节点自己的 telemetry/state/event Topic，B 也可发布 ack。
 * telemetry 使用 QoS 0，其余使用 QoS 1。
 * @param payload 调用期间有效的 NUL 结尾 JSON 字符串，不转移其内存所有权。
 * @return Paho 返回值；断线、Topic/参数无效或超出缓冲限制时返回 -1。
 */
int SproutSyncMqttPublishPayload(SproutSyncMqtt *mqtt, const char *topic,
    enum QoS qos, const char *payload);
/**
 * 编码并发布一条遥测信封。
 *
 * @param boot_id 固件启动时生成的会话标识。
 * @param seq 本次启动会话内递增的消息序号。
 * @param uptime_ms 设备相对运行时间，单位为毫秒。
 * @param lux_valid 表示传感器值是否有效。
 * @param lux lux_valid 非零时的照度值，单位为 lux。
 * @return Paho 发布结果；尚未具备发布条件时返回 -1。
 */
int SproutSyncMqttPublishTelemetry(
    SproutSyncMqtt *mqtt,
    const char *boot_id,
    uint64_t seq,
    uint64_t uptime_ms,
    int lux_valid,
    float lux);

#endif
