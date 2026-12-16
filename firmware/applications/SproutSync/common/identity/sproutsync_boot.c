/**
 * @file sproutsync_boot.c
 * @brief 使用固定 Hi3861 SDK 的 TRNG 生成 128 位随机启动会话。
 *
 * 硬件随机标识提供极低的碰撞概率，不承诺数学上的绝对唯一性。
 * bootId 只在应用启动时生成；MQTT 断线重连不能调用本模块换会话。
 */
#include <string.h>

#include "hi_cipher.h"

#include "sproutsync_boot.h"
#include "sproutsync_protocol.h"

#define SPROUTSYNC_BOOT_RANDOM_BYTES 16U
typedef char SproutSyncBootTagMustFit[
    sizeof(SPROUTSYNC_BOOT_ID_PREFIX) + 2U * SPROUTSYNC_BOOT_RANDOM_BYTES <= SPROUTSYNC_BOOT_ID_BUFFER_SIZE ? 1 : -1];

int SproutSyncBuildBootId(char *buffer, size_t buffer_size)
{
    static const char prefix[] = SPROUTSYNC_BOOT_ID_PREFIX;
    static const char hex[] = "0123456789abcdef";
    unsigned char random_bytes[SPROUTSYNC_BOOT_RANDOM_BYTES] = {0};
    char candidate[sizeof(prefix) + SPROUTSYNC_BOOT_RANDOM_BYTES * 2U];
    const size_t prefix_length = sizeof(prefix) - 1U;
    unsigned char any_nonzero = 0;

    if (buffer == NULL || buffer_size == 0U) {
        return -1;
    }
    (void)memset(buffer, 0, buffer_size);
    if (buffer_size < sizeof(candidate)) {
        return -1;
    }

    /* app_main 的 peripheral_init 已先初始化 Cipher，不在应用任务中重做。 */
    if (hi_cipher_trng_get_random_bytes(random_bytes, sizeof(random_bytes)) != 0U) {
        return -1;
    }
    for (size_t i = 0; i < sizeof(random_bytes); ++i) {
        any_nonzero |= random_bytes[i];
    }
    /* 只拒绝明显的全零失败样本；这不是硬件熵质量检测或随机性认证。 */
    if (any_nonzero == 0U) {
        return -1;
    }

    (void)memcpy(candidate, prefix, prefix_length);
    for (size_t i = 0; i < sizeof(random_bytes); ++i) {
        candidate[prefix_length + 2U * i] = hex[random_bytes[i] >> 4];
        candidate[prefix_length + 2U * i + 1U] = hex[random_bytes[i] & 0x0fU];
    }
    candidate[sizeof(candidate) - 1U] = '\0';
    /* 所有步骤成功才拷出完整标识，失败时不会暴露半截 bootId。 */
    (void)memcpy(buffer, candidate, sizeof(candidate));
    return 0;
}
