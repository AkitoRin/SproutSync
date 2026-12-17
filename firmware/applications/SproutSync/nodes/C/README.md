# C 节点

C 使用 E53_SC2/MPU6050 读取三轴加速度并计算 `pitchDeg` 和 `rollDeg`。

- `sproutsync/v1/telemetry/C` 使用 QoS 0，携带 `quality.imu` 和姿态角。
- `sproutsync/v1/state/C` 使用 QoS 1。单盆版没有舱盖，`coverState` 可为 `UNKNOWN`。启用姿态标定后，每秒发送一次当前保护状态，状态变化时提前发送，重连时重新声明。这样单独重启 B 也能获得当前姿态。
- 每 200 ms 采样。相对标定重力方向连续五次偏离不超过 20° 时，上报 `quality.imu=ok`、`quality.potTilt=ok`、`safetyMode=NORMAL` 和 `faultCode=NONE`。离开这个范围或检测到读数无效即撤销直立许可，未确认倾倒时用 `INIT` 表示等待直立。期间不触发双闪或新的倾倒事件。
- 连续偏离至少 45° 满 25 秒，双闪并发布 `POT_TIPPED`，后续状态保持 `MAINT` 及 `faultCode=POT_TIPPED`。稳定扶正后熄灯，发布 `POT_UPRIGHT` 并恢复直立状态。IMU 故障不会解除已确认的倾倒保护。
- 开合状态机使用连续样本防抖。主机测试已验证它生成 `COVER_OPENED`、`COVER_CLOSED` 并使用 QoS 1 发布到 `sproutsync/v1/event/C`。

启用盖状态判定还有两项工作。将 C 固定到盖子后采集实测姿态，并让正式 SDK 编译的状态机读取私有阈值。现有主机测试通过编译参数传入阈值。

私有配置模板是 `config/sproutsync_private_config_c.h.example`。在 Ubuntu 复制为
`config/sproutsync_private_config_c.h`，填写 Wi-Fi 名称/密码、Windows Broker
地址及 C 账号密码。模板已经选择 C profile、账号 C、client ID `sproutsync-C`
和端口 1883。正式编译前，保留旧 B 配置并将 C 配置选为
`config/sproutsync_private_config.h`；仅编辑带 `_c` 的文件不会自动切换构建身份。
