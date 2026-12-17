/**
 * @file sproutsync_node_hooks.h
 * @brief 公共运行循环调用的节点业务扩展接口。
 *
 * 公共运行循环不直接包含 B 的输入队列、BH1750 或 C 的 MPU6050；节点目录
 * 提供硬件初始化和消息发布实现。这样 C 不会误走 A/B 的光照路径。
 */
#ifndef SPROUTSYNC_NODE_HOOKS_H
#define SPROUTSYNC_NODE_HOOKS_H
#include <stdint.h>
#include "sproutsync_mqtt.h"
/** 启动当前节点的附加任务；没有附加任务的节点返回 0。 */
int SproutSyncNodeStart(void);
/** 初始化当前节点使用的板级硬件。 */
int SproutSyncNodeHardwareInit(void);
/**
 * 采集一次数据并发布当前节点消息。
 *
 * 节点负责按消息数量递增 seq；公共运行循环只负责连接、重连和周期调度。
 */
int SproutSyncNodePublishCycle(
    SproutSyncMqtt *mqtt,
    const char *boot_id,
    uint64_t *seq,
    uint64_t uptime_ms);
/** B flushes state and acknowledgments. C flushes posture updates between telemetry frames. */
int SproutSyncNodePublishPending(SproutSyncMqtt *mqtt, const char *boot_id, uint64_t *seq, uint64_t uptime_ms);
#endif
