/**
 * @file sproutsync_boot.h
 * @brief 由硬件随机源生成一次启动会话标识。
 */
#ifndef SPROUTSYNC_BOOT_H
#define SPROUTSYNC_BOOT_H

#include <stddef.h>

/** 容纳节点前缀、128 位随机数的 32 个十六进制字符及终止符。 */
#define SPROUTSYNC_BOOT_ID_BUFFER_SIZE 48U

/**
 * 在本次应用任务启动时生成 bootId，成功后由调用者保存至本次启动结束。
 *
 * 固定 SDK 在 APP_FEATURE_INIT 之前初始化 Cipher；这里不重复初始化。
 * 失败时清空可用输出缓冲区，不退回 tick、rand() 或 Flash 计数器。
 *
 * @param[out] buffer 启动标识的输出缓冲区。
 * @param buffer_size 调用者提供的实际缓冲区容量。
 * @return 成功返回 0；参数、随机源或明显退化样本检查失败返回 -1。
 */
int SproutSyncBuildBootId(char *buffer, size_t buffer_size);

#endif
