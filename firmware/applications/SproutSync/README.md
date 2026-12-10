# SproutSync 固件应用目录

本目录是 SproutSync 在固定 BearPi SDK 中使用的应用 overlay。`BUILD.gn` 选择当前节点 profile 并编译公共模块与节点模块。真实 Wi‑Fi、MQTT 用户名、密码和 Broker 地址只在私有构建配置中填写，不提交 Git。

## 目录职责

```text
common/
├── mqtt/       MQTT 连接、重连、发布和基础接收接口
├── wifi/       Wi‑Fi STA、扫描、关联和 DHCP
├── protocol/   公共协议字段和 Topic 相关定义
├── identity/   bootId 生成
└── runtime/    A/B/C 共用的网络、周期调度和节点钩子

boards/
├── e53_sc1/    E53_SC1 的 BH1750 驱动，A/B 使用
└── e53_sc2/    E53_SC2 的 MPU6050 读取与静态倾角估计

nodes/
├── A/          A 的环境光照遥测
├── B/          B 的接收队列、cJSON 解析、观察状态和后续安全策略
└── C/          C 的姿态遥测、盖状态与开合事件编码

config/
├── sproutsync_private_config.h.example
└── sproutsync_private_config_c.h.example
```

`common/` 只放多个节点共同使用的基础设施。BH1750 不属于所有节点的公共通信代码，所以放在 `boards/e53_sc1/`。C 使用 E53_SC2 和 MPU6050，不应依赖 BH1750。

## 私有配置

将模板复制为私有文件：

```text
config/sproutsync_private_config.h.example
→ config/sproutsync_private_config.h
```

只选择一个节点 profile：

```c
#define SPROUTSYNC_NODE_PROFILE_A 1
/* 或 SPROUTSYNC_NODE_PROFILE_B，或 SPROUTSYNC_NODE_PROFILE_C */
```

同时填写本地 Wi‑Fi、Broker、用户名、密码和唯一 MQTT client ID。私有文件不进入 Git。节点身份由 profile 宏决定，不由目录名称或手工修改 JSON 决定。

## 当前节点状态

- A 和 B 共用 E53_SC1/BH1750 遥测基础。A 发布 `telemetry/A` 和 `lux`，B 发布 `telemetry/B` 和 `feedbackLux`。
- B 额外编译 A/C 输入队列、cJSON 校验和只观察状态；这些文件位于 `nodes/B/`，当前不启动执行器。
- C 使用 MPU6050 读取姿态，发布 QoS 0 的 `telemetry/C` 和 QoS 1 的 `state/C`。开合状态机和 QoS 1 的 `event/C` 编码已通过主机测试。当前 SDK 构建仍上报 `UNKNOWN`，启用判定需要接入正式构建的私有阈值并完成盖体标定。
- 公共运行入口只调度节点接口：`SproutSyncNodeHardwareInit()` 初始化当前硬件，`SproutSyncNodePublishCycle()` 完成当前节点采样与上报。A/B 接 BH1750，C 接 MPU6050。
- 2026-12-07 已用独立的 B/C 固件验证 C→B 的真实状态传输，以及 B/C→后端的遥测入库。

## 构建入口

公共 overlay 传到固定 SDK 的 `applications/SproutSync/` 后，在 SDK 根目录执行：

```sh
export PATH="$HOME/gn:$HOME/ninja:$HOME/gcc_riscv32/bin:$PATH"
python build.py BearPi-HM_Nano
```

实际构建前必须确认私有配置中的 profile、Wi‑Fi、Broker 地址、账号和 client ID。构建产物和私有配置不提交到仓库。

## 手上只有 C 板时的验收

先验证 C → Mosquitto → SERVER → SQLite → HTTP，不需要 B 在线。C 使用独立账号与 `sproutsync-C` client ID，私有配置只选择 C profile。先核对本轮固件哈希再烧录。

1. 串口应出现 `node=C`、`boot-c-<32位随机串>`、MPU6050 初始化结果和 MQTT 连接结果。
2. 每约 10 秒采样一次，共用一个 `bootId` 和全局 `seq`，依次发布 `telemetry/C` 和 `state/C`。读取失败时遥测角度为 `null`，`quality.imu` 为 `invalid`。当前构建的盖状态为 `UNKNOWN`。
3. 倾斜板子观察 pitch/roll 变化；快速移动时加速度不适合静态倾角估计，可能上报 invalid。这不是校准后的盖子状态。
4. 后端需要 MQTT 登录/订阅成功，并能查询 C 的历史数据；首次以后的新 bootId 可能须通过已有本机会话确认流程选择。
5. 与 B 联调时核对它是否接受真实的 `state/C`。启用并标定盖状态判定后，再验证 `OPEN`、`CLOSED` 与 `event/C`。

串口发布日志采用 topic、rc、qos、bytes 的短摘要；完整 JSON 在 Broker 订阅端和后端记录中查看。
