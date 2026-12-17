/** @file sproutsync_inputs.h @brief 将网络回调与 B 观察任务分开，禁止执行器动作。 */
#ifndef SPROUTSYNC_INPUTS_H
#define SPROUTSYNC_INPUTS_H
#include <stddef.h>
/** 创建有界队列和观察任务；失败返回 -1，调用方应停止本次应用启动。 */
int SproutSyncInputsStart(void);
/**
 * 非阻塞深拷贝一帧。数据超限或队列已满时整帧拒绝并撤销原观察。
 * 网络缓冲区允许没有 NUL 结尾，回调返回后不再引用该缓冲区。
 */
int SproutSyncInputsEnqueue(const char *topic, size_t topic_length, const char *payload,
    size_t payload_length, int qos, int retained, int duplicate);
/** 网络连接失效时切换代次，旧队列不能恢复当前观察。 */
void SproutSyncInputsInvalidate(void);

#include "sproutsync_private_config.h"
#if defined(SPROUTSYNC_NODE_PROFILE_B)
#include "sproutsync_control.h"
/** Copy only actuator inputs from REAL observations, using the original receive times. */
void SproutSyncInputsReadControl(SproutSyncControlInputs *inputs);
/** STOP_ALL bypasses the normal FIFO so a backlog cannot delay emergency shutdown. */
int SproutSyncInputsTakeCommand(SproutSyncCommand *command, int allow_stop, int allow_normal);
void SproutSyncInputsAcceptNewSessions(void);
#endif
#endif
