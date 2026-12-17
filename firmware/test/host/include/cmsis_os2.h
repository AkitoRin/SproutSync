/** 主机语法检查使用的 CMSIS 声明，不运行 LiteOS。 */
#ifndef SPROUTSYNC_HOST_CMSIS_OS2_H
#define SPROUTSYNC_HOST_CMSIS_OS2_H
#include <stdint.h>
typedef void (*osThreadFunc_t)(void *argument);
typedef struct {const char *name; uint32_t stack_size; int priority;} osThreadAttr_t;
#define osPriorityNormal 0
#define osPriorityBelowNormal (-1)
#define osPriorityAboveNormal 1
uint32_t osKernelGetTickCount(void);
uint32_t osKernelGetTickFreq(void);
int osDelay(uint32_t ticks);
void *osThreadNew(osThreadFunc_t function, void *argument, const osThreadAttr_t *attributes);
typedef void *osMessageQueueId_t;
typedef int32_t osStatus_t;
#define osOK 0
int32_t osKernelLock(void);
int32_t osKernelRestoreLock(int32_t state);
osMessageQueueId_t osMessageQueueNew(uint32_t count, uint32_t size, const void *attributes);
osStatus_t osMessageQueuePut(osMessageQueueId_t queue, const void *message, uint8_t priority, uint32_t timeout);
osStatus_t osMessageQueueGet(osMessageQueueId_t queue, void *message, uint8_t *priority, uint32_t timeout);
osStatus_t osMessageQueueDelete(osMessageQueueId_t queue);
#endif
