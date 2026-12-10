/** 主机测试的 TRNG 声明替身；不是硬件随机实现，不调用初始化接口。 */
#ifndef SPROUTSYNC_HOST_HI_CIPHER_H
#define SPROUTSYNC_HOST_HI_CIPHER_H
#include <stdint.h>
typedef uint32_t hi_u32;
typedef unsigned char hi_u8;
hi_u32 hi_cipher_trng_get_random_bytes(hi_u8 *random_bytes, hi_u32 size);
#endif
