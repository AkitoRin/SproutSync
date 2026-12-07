# M1-B1 单板到多板 MQTT 联调计划

## 1. 运行时拓扑

三块板不直接建立 TCP 连接。三块板都连接到同一个 Mosquitto Broker：

~~~text
BearPi A ─┐
BearPi B ─┼─ Wi-Fi 热点/可信局域网 ─ Windows Mosquitto
BearPi C ─┘                                  │
                                         mosquitto_sub
~~~

GitHub 只负责同步源码、Schema、fixtures 和构建记录；它不承担运行时消息转发。

## 1.1 本轮联调前置检查（开发热点环境）

手机热点会通过 DHCP 重新分配地址，即使用户没有主动修改热点设置，Windows 和开发板重新连接后也可能换到新的网段。每次联调前请重新确认 Windows 的 WLAN IPv4、各板 IP 和热点网关，不要把上一次现场地址写入公共代码。本轮临时 Broker 地址必须同时出现在三处：

1. Mosquitto 的 `listener` 地址；
2. SERVER 后端的私有 `.env`；
3. 各开发板私有构建配置中的 `SPROUTSYNC_BROKER_HOST`。

三处不一致时，Wi-Fi 仍可能显示成功，但 MQTT TCP 会失败。更新地址后先确认 Mosquitto 已监听当前 Windows 地址，再启动后端，最后烧录设备。不要把 `127.0.0.1` 写入开发板配置；那只代表开发板自身。

这只是本地联调步骤。产品版本应使用固定 Broker、稳定 DNS 主机名或首次配网保存的 Broker 配置，不能依赖个人手机热点地址。

单板时可以先测试：

~~~text
A ──> Windows Mosquitto ──> mosquitto_sub
~~~

多板时使用：

~~~text
A ──┐
B ──┼─> 同一个 Windows Mosquitto ──> 观察端或后端
C ──┘
~~~

## 2. 三个节点必须有不同身份

不能把当前 A 固件原样烧录给三块板。否则三块板会使用相同的：

- <code>senderId</code>；
- MQTT client ID；
- Topic；
- 节点职责。

至少要分别构建：

| 板子 | senderId | MQTT client ID | 发布 Topic |
| --- | --- | --- | --- |
| A | <code>A</code> | <code>sproutsync-A</code> | <code>sproutsync/v1/telemetry/A</code> |
| B | <code>B</code> | <code>sproutsync-B</code> | <code>sproutsync/v1/telemetry/B</code>、<code>state/B</code>、<code>ack/B</code> |
| C | <code>C</code> | <code>sproutsync-C</code> | <code>sproutsync/v1/telemetry/C</code>、<code>state/C</code>、<code>event/C</code> |

当前 B 版本已经把节点身份、Topic、启动 ID 前缀和 A/B 光照字段改为编译期 profile；profile 在私有构建配置中选择，不能靠刷完以后手工改 JSON。当前仓库只完成了 B 的真实遥测和 A/C 订阅日志；C 的 MPU6050 驱动与 C 镜像仍待实现。

每块板还要有自己的 <code>bootId</code> 和 <code>seq</code>。不同板子的 <code>seq</code> 不需要互相递增。

## 3. Topic 路由关系

| 消息 | 发布者 | 主要订阅者 | 作用 |
| --- | --- | --- | --- |
| <code>telemetry/A</code> | A | B、SERVER/观察端 | A 的光照、土壤、空气数据 |
| <code>telemetry/B</code> | B | SERVER/观察端 | B 的反馈光照或状态相关测量 |
| <code>telemetry/C</code> | C | SERVER/观察端 | C 的姿态测量 |
| <code>state/A</code>、<code>state/B</code>、<code>state/C</code> | 对应节点 | B 或 SERVER | 节点状态快照 |
| <code>event/A</code>、<code>event/B</code>、<code>event/C</code> | 对应节点 | B 或 SERVER | 离散事件 |
| <code>command/B</code> | SERVER | B | 后续才启用的控制命令 |
| <code>ack/B</code> | B | SERVER | 后续才启用的执行回执 |

第一阶段只需要验证 A 的 <code>telemetry/A</code>。多板第一轮不需要启用 command/B。

## 4. Broker 位置

三个人如果在同一个手机热点或可信局域网中，可以指定一台 Windows 电脑作为 Broker 主机：

- 所有板子使用同一个 Broker IP；
- 不能使用 <code>127.0.0.1</code> 或 <code>localhost</code>；
- Broker 必须监听 Windows 在该热点网络上的地址；
- Windows 防火墙只允许可信热点网段访问 TCP 1883；
- A、B、C 使用不同 MQTT 用户名和 client ID。

如果三个人不在同一个局域网，就不能直接使用某个人电脑的局域网地址。需要先评审 VPN、远程 Broker 或其他可信网络方案。

## 5. 推荐测试阶段

### 阶段 M1-B1-准备：三位成员先统一的信息

每位成员在烧录前把以下信息写入团队共享的测试记录：

- 节点身份：A、B 或 C；
- 扩展板型号：E53_SC1 或 E53_SC2；
- 当前固件版本和 `.bin` SHA-256；
- 私有配置中的 MQTT 用户名和 client ID（不要共享密码）；
- 使用的 Broker 主机名/IP 和端口；
- 当前测试标记：`REAL` 或 `SIM`。

三块板必须使用不同的 MQTT client ID 和认证身份。不要让队友把 B 的私有配置、Wi-Fi 密码或 SERVER 密码提交到 GitHub。

### 阶段 M1-B1-单板并行开发

- A 队友：完成 E53_SC1 的 `telemetry/A`，字段使用 `data.lux` 与 `quality.lux`。
- B 节点：先验证自身 `feedbackLux`，再验证收到 A/C 后只观察更新；本阶段不启动灯、水泵或远程 command。
- C 队友：完成 E53_SC2/MPU6050 的姿态读取，生成 `state/C`、`event/C`；先使用 `OPEN/CLOSED/UNKNOWN` 和 `quality.imu` 验证消息。

没有 A/C 实物时，可使用仓库 `tools/sim-inputs.mjs` 做 SIM 接收测试。SIM 到达真实 B 只证明 Broker 和 B 接收路径，不等于 A→B、C→B 的三板 REAL 验收。

### 阶段 M1-B1-A：单板 A

硬件：A 一块。

检查：

1. A 获取 Wi-Fi 地址；
2. A 连接 Broker；
3. A 读取 BH1750；
4. A 发布 <code>sproutsync/v1/telemetry/A</code>；
5. Windows <code>mosquitto_sub</code> 收到 <code>source: REAL</code> 的 JSON；
6. Node.js contract 校验通过。

### 阶段 M1-B1-ABC-连接冒烟

硬件：A、B、C 三块。

每块板只做连接和自己的安全消息：

1. 三块板获得不同 IP；
2. 三个 client ID 同时在线；
3. 三个 <code>senderId</code> 不重复；
4. 各自只发布自己的 Topic；
5. 观察端订阅 <code>sproutsync/v1/#</code>，能区分 A/B/C；
6. 重启其中一块时，另外两块仍保持连接。

### 阶段 M1-B1-路由验证

先不控制执行器，只验证订阅关系：

1. B 能收到 A 的 telemetry；
2. B 能收到 C 的维护状态/事件；
3. A 不能发布 <code>telemetry/B</code>；
4. C 不能订阅 <code>command/B</code>；
5. SERVER/观察端能看到设备消息；
6. Broker ACL 拒绝越权发布和订阅。

### 阶段 M1-B1-状态一致性

检查：

- <code>senderId</code> 与 Topic 后缀一致；
- <code>kind</code> 与 Topic 类型一致；
- <code>bootId + seq</code> 能区分重启和乱序；
- <code>source</code>、<code>quality</code> 和传感器实际状态一致；
- Broker 断开后消息不会被误认为执行器已完成。

<code>command/B</code>、水泵、补光和真实负载动作留到后续安全评审后再测试。

## 6. 每次多板测试要保存的证据

每块板都记录：

- 节点 ID：A/B/C；
- 固件 Git commit；
- SDK commit；
- 固件 <code>.bin</code> SHA-256；
- MQTT client ID；
- 串口日志；
- 板子获得的 IP；
- Broker IP 和端口；
- 收到的完整 Topic 和 JSON；
- 测试时是 <code>REAL</code> 还是 <code>SIM</code>。

观察端可以使用：

~~~powershell
& 'P:\Infrastructure\Mosquitto\mosquitto_sub.exe' -h <BROKER_IP> -p 1883 -t 'sproutsync/v1/#' -q 0 -v
~~~

这只是观察，不代表已经实现后端业务。后续接入 backend 时，backend 才负责数据库、状态聚合、审计和命令生命周期。
