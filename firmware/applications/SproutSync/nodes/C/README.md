# C 节点

C 使用 E53_SC2/MPU6050 读取三轴加速度并计算 `pitchDeg` 和 `rollDeg`。

- `sproutsync/v1/telemetry/C` 使用 QoS 0，携带 `quality.imu` 和姿态角。
- `sproutsync/v1/state/C` 使用 QoS 1，当前 SDK 构建报告 `coverState: UNKNOWN`。
- 开合状态机使用连续样本防抖。主机测试已验证它生成 `COVER_OPENED`、`COVER_CLOSED` 并使用 QoS 1 发布到 `sproutsync/v1/event/C`。

启用盖状态判定还有两项工作。将 C 固定到盖子后采集实测姿态，并让正式 SDK 编译的状态机读取私有阈值。现有主机测试通过编译参数传入阈值。

私有配置模板是 `config/sproutsync_private_config_c.h.example`。在 Ubuntu 复制为
`config/sproutsync_private_config_c.h`，填写 Wi-Fi 名称/密码、Windows Broker
地址及 C 账号密码。模板已经选择 C profile、账号 C、client ID `sproutsync-C`
和端口 1883。正式编译前，保留旧 B 配置并将 C 配置选为
`config/sproutsync_private_config.h`；仅编辑带 `_c` 的文件不会自动切换构建身份。
