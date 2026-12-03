/** 保留入口引用，使主机 -Werror 检查同时覆盖静态入口函数。 */
#ifndef SPROUTSYNC_HOST_OHOS_INIT_H
#define SPROUTSYNC_HOST_OHOS_INIT_H
#define APP_FEATURE_INIT(function) \
    static void (* const host_registered_start)(void) __attribute__((used)) = function
#endif
