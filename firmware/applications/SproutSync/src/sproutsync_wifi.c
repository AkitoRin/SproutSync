/**
 * @file sproutsync_wifi.c
 * @brief 基于固定 BearPi D2/D5 API 的 Wi-Fi STA 和 DHCP 适配器。
 *
 * 保留扫描步骤，是因为当前 SDK 基线的示例流程使用扫描结果创建 STA
 * 配置。凭据只来自被忽略的私有配置头文件。
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "lwip/netif.h"
#include "lwip/netifapi.h"
#include "lwip/api_shell.h"
#include "cmsis_os2.h"
#include "wifi_device.h"
#include "wifiiot_errno.h"
#include "ohos_init.h"

#include "sproutsync_private_config.h"

#define SPROUTSYNC_WIFI_TIMEOUT_SECONDS 20
#define SPROUTSYNC_WIFI_PORT "wlan0"

static int g_scan_success;
static int g_connect_success;
static int g_ssid_count;
static WifiEvent g_wifi_event_handler;
static WifiErrorCode g_wifi_error;

/** 记录异步扫描结果已经准备好。 */
static void OnWifiScanStateChanged(int state, int size)
{
    (void)state;
    if (size > 0) {
        g_ssid_count = size;
        g_scan_success = 1;
    }
}

/** 记录关联状态；只有关联成功后才启动 DHCP。 */
static void OnWifiConnectionChanged(int state, WifiLinkedInfo *info)
{
    (void)info;
    g_connect_success = (state > 0);
    printf("[SproutSync][WiFi] connection state=%d\r\n", state);
}

/** WifiEvent 要求提供、但当前 STA 模式未使用的 AP 回调。 */
static void OnHotspotStaJoin(StationInfo *info)
{
    (void)info;
}

/** WifiEvent 要求提供、但当前 STA 模式未使用的 AP 回调。 */
static void OnHotspotStaLeave(StationInfo *info)
{
    (void)info;
}

/** WifiEvent 要求提供、但当前 STA 模式未使用的 AP 回调。 */
static void OnHotspotStateChanged(int state)
{
    (void)state;
}

/** 在启用 STA 接口前注册回调。 */
static void RegisterWifiCallbacks(void)
{
    (void)memset(&g_wifi_event_handler, 0, sizeof(g_wifi_event_handler));
    g_wifi_event_handler.OnWifiScanStateChanged = OnWifiScanStateChanged;
    g_wifi_event_handler.OnWifiConnectionChanged = OnWifiConnectionChanged;
    g_wifi_event_handler.OnHotspotStaJoin = OnHotspotStaJoin;
    g_wifi_event_handler.OnHotspotStaLeave = OnHotspotStaLeave;
    g_wifi_event_handler.OnHotspotStateChanged = OnHotspotStateChanged;

    g_wifi_error = RegisterWifiEvent(&g_wifi_event_handler);
    printf("[SproutSync][WiFi] RegisterWifiEvent=%d\r\n", g_wifi_error);
}

/** 在有界超时时间内等待 SDK 的异步扫描回调。 */
static int WaitForScan(void)
{
    int remaining = SPROUTSYNC_WIFI_TIMEOUT_SECONDS;
    while (remaining-- > 0) {
        if (g_scan_success) {
            return 0;
        }
        sleep(1);
    }
    return -1;
}

/** 等待关联，避免热点不存在时永久阻塞。 */
static int WaitForConnection(void)
{
    int remaining = SPROUTSYNC_WIFI_TIMEOUT_SECONDS;
    while (remaining-- > 0) {
        if (g_connect_success) {
            return 0;
        }
        sleep(1);
    }
    return -1;
}

/**
 * 扫描并选择配置中的 SSID，完成关联后返回 wlan0 netif。
 *
 * @param[out] netif_out 后续 DHCP 请求使用的网络接口。
 * @return 关联成功返回 0；配置的 SSID 无法使用时返回 -1。
 */
static int ConnectToConfiguredSsid(struct netif **netif_out)
{
    WifiScanInfo *scan_info = NULL;
    unsigned int scan_capacity = WIFI_SCAN_HOTSPOT_LIMIT;
    int result = -1;
    struct netif *netif = NULL;

    scan_info = (WifiScanInfo *)malloc(sizeof(WifiScanInfo) * WIFI_SCAN_HOTSPOT_LIMIT);
    if (scan_info == NULL) {
        return -1;
    }

    for (int attempt = 0; attempt < 3; ++attempt) {
        g_scan_success = 0;
        g_ssid_count = 0;
        scan_capacity = WIFI_SCAN_HOTSPOT_LIMIT;
        if (Scan() != WIFI_SUCCESS) {
            printf("[SproutSync][WiFi] Scan failed\r\n");
            continue;
        }
        if (WaitForScan() != 0) {
            printf("[SproutSync][WiFi] scan timeout\r\n");
            continue;
        }
        g_wifi_error = GetScanInfoList(scan_info, &scan_capacity);
        if (g_wifi_error != WIFI_SUCCESS) {
            printf("[SproutSync][WiFi] GetScanInfoList=%d\r\n", g_wifi_error);
            continue;
        }

        for (int i = 0; i < g_ssid_count; ++i) {
            if (strcmp(SPROUTSYNC_WIFI_SSID, scan_info[i].ssid) != 0) {
                continue;
            }

            WifiDeviceConfig config = {0};
            int config_id = -1;
            (void)strncpy(config.ssid, SPROUTSYNC_WIFI_SSID, sizeof(config.ssid) - 1);
            (void)strncpy(config.preSharedKey, SPROUTSYNC_WIFI_PASSWORD, sizeof(config.preSharedKey) - 1);
            config.securityType = WIFI_SEC_TYPE_PSK;

            g_wifi_error = AddDeviceConfig(&config, &config_id);
            if (g_wifi_error != WIFI_SUCCESS) {
                printf("[SproutSync][WiFi] AddDeviceConfig=%d\r\n", g_wifi_error);
                break;
            }

            g_connect_success = 0;
            g_wifi_error = ConnectTo(config_id);
            if (g_wifi_error != WIFI_SUCCESS || WaitForConnection() != 0) {
                printf("[SproutSync][WiFi] ConnectTo failed=%d\r\n", g_wifi_error);
                break;
            }

            netif = netifapi_netif_find(SPROUTSYNC_WIFI_PORT);
            if (netif == NULL) {
                printf("[SproutSync][WiFi] netif not found\r\n");
                break;
            }
            *netif_out = netif;
            result = 0;
            break;
        }

        if (result == 0) {
            break;
        }
        printf("[SproutSync][WiFi] configured SSID not connected, retry=%d\r\n", attempt + 1);
    }

    free(scan_info);
    return result;
}

/**
 * 启动 Wi-Fi STA，并等待接口获取 DHCP 租约。
 *
 * @return 可以尝试 TCP 时返回 0；任何有界初始化失败时返回 -1。
 */
int SproutSyncWifiConnect(void)
{
    struct netif *netif = NULL;

    RegisterWifiCallbacks();

    g_wifi_error = EnableWifi();
    if (g_wifi_error != WIFI_SUCCESS) {
        printf("[SproutSync][WiFi] EnableWifi=%d\r\n", g_wifi_error);
        return -1;
    }
    if (IsWifiActive() == 0) {
        printf("[SproutSync][WiFi] station is not active\r\n");
        return -1;
    }

    if (ConnectToConfiguredSsid(&netif) != 0) {
        return -1;
    }

    if (dhcp_start(netif) != ERR_OK) {
        printf("[SproutSync][WiFi] dhcp_start failed\r\n");
        return -1;
    }

    for (int remaining = SPROUTSYNC_WIFI_TIMEOUT_SECONDS; remaining > 0; --remaining) {
        if (dhcp_is_bound(netif) == ERR_OK) {
            printf("[SproutSync][WiFi] DHCP bound\r\n");
            netifapi_netif_common(netif, dhcp_clients_info_show, NULL);
            return 0;
        }
        sleep(1);
    }

    printf("[SproutSync][WiFi] DHCP timeout\r\n");
    return -1;
}
