/**
 * @file sproutsync_wifi.h
 * @brief M1-B1 发布程序使用的 Wi-Fi STA 初始化。
 */
#ifndef SPROUTSYNC_WIFI_H
#define SPROUTSYNC_WIFI_H

/**
 * 连接配置中的热点并等待 DHCP。
 *
 * @return 获取可用 DHCP 租约后返回 0；扫描、关联、接口或 DHCP 失败时返回 -1。
 */
int SproutSyncWifiConnect(void);

#endif
