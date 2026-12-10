# M1-B1 C 与 B 联调说明

## 目标

C 的职责是维护保护感知。E53_SC2 上的 MPU6050 观察盖子的姿态变化，向 Broker 发布姿态遥测、维护状态和离散事件。B 是维护保护的最终裁决节点，接收 C 的状态和事件后决定是否允许危险执行器动作。

C 不直接连接 B。实际路径如下。

```text
C ── Wi-Fi/MQTT ──> Mosquitto Broker ── MQTT ──> B
                         │
                         └──> SERVER/观察端
```

当前实现已经具备以下部分。

- C 发布 `sproutsync/v1/telemetry/C`，QoS 0，携带 `pitchDeg`、`rollDeg` 和 `quality.imu`。
- C 发布 `sproutsync/v1/state/C`，QoS 1。当前 SDK 构建报告 `coverState=UNKNOWN`。
- B 订阅 `state/C` 和 `event/C`，并对消息做 Topic、信封、字段、序号、启动会话、新鲜度和 retained 检查。
- B 当前只观察并记录 C 状态，不驱动灯、泵，也没有把 `OPEN` 自动转换成停泵动作。
- `event/C` 的契约、B 的解析路径和 C 的状态机已通过主机验证。正式 SDK 尚待接入私有阈值并完成盖体标定。

## 2026-12-07 真机联调记录

| 链路 | 结果与依据 |
| --- | --- |
| C → Mosquitto → B | 通过状态传输。C 串口连续记录 `imu=ok` 和 `state/C rc=0 qos=1`。B 连续接受同一次启动的真实状态帧，串口出现 `source=REAL node=C result=accepted`，例如 `seq=15`、`17`、`19`。 |
| B/C → Mosquitto → 后端 | 两板的 `source=REAL` 遥测已进入 SQLite，能从 HTTP 查询。后端也查到 C 的 `state/C` 序号 193，`quality.imu=ok`、`coverState=UNKNOWN`。 |

B 串口同时显示 `cover=UNKNOWN observed=0 controlAllowed=0`，表示消息已接受，盖子位置仍未判定。B 的新启动会话持续写入遥测历史，设备摘要仍显示上一次确认的会话。开合事件、停泵与禁启仍待实物验证。

本次 B/C 固件在固定 SDK `275854412f9d3f1b8fae62aeef25b81095b449ac` 上分别执行 `python build.py BearPi-HM_Nano` 后烧录。构建时工作区基于 `855e33d`，两份固件的应用源码与后续提交 `76d7ff6` 一致。

| 节点 | All-in-one 固件 SHA-256 |
| --- | --- |
| B | `d44b6cddaafa7b670dcbcf18e28de9f72e1c51ea5990cd22c87903cba1875d9a` |
| C | `855bad130a237817a3263c19ffbefb699d5793ece561bf930431f8d8410d65d5` |

## C 板的物理位置

C 应该刚性固定在养成舱盖上，优先选择盖子内侧靠近盖子主体的位置。传感器平面要和盖子保持固定关系，安装方向要做标记，排线要有应力释放并避开铰链夹点、泵和可能积水的位置。

把 C 放在仓体底部或桌面上，只能观察仓体自身是否被搬动或倾斜，不能可靠判断盖子是否打开。若盖子有明显的铰链轴，C 不必贴在铰链旁边，但必须随盖子一起转动。

B 继续放在执行器和电源驱动附近，便于本地控制灯和泵。A 放在光照和环境传感器适合采样的位置。三块板都连接同一个 Broker，物理上可以分散放置，网络上必须处于同一可达的 2.4 GHz 局域网或热点。

## C 实际检测什么

C 检测的是盖子维护状态，不是植物健康，也不是完整的养成仓环境状态。项目中的 `coverState` 用于表达以下状态。

| 状态 | 含义 |
| --- | --- |
| `CLOSED` | 盖子处于经过标定的关闭姿态 |
| `OPEN` | 盖子处于经过标定的打开姿态 |
| `UNKNOWN` | 姿态在过渡区、传感器无效、尚未标定或数据已失效 |

盖子半开、手扶晃动和快速开合都应先进入 `UNKNOWN` 或过渡状态。只有稳定到达阈值并通过防抖后，C 才发布 `COVER_OPENED` 或 `COVER_CLOSED` 事件。

## 标定顺序

当前已经完成的是 MPU6050 的静态采样质量检查。正反面静置时连续出现 `imu=ok`，说明 I2C 读取和加速度质量路径通过，但这还没有建立盖子状态阈值。

安装 C 后按下面顺序采样，并保存串口原始记录。

1. 盖子完全关闭，保持静止约 30 秒。
2. 盖子完全打开，保持静止约 30 秒。
3. 盖子半开和手扶晃动各采样一组。
4. 连续完成至少三次关闭到打开再到关闭的动作。
5. 比较 `pitchDeg`、`rollDeg` 的分离度，选择区分关闭与打开最稳定的轴。

阈值应由这些已安装状态的数据确定，并设置滞回带和连续样本数量。不能直接把实验室中的 45 度或 90 度写成产品阈值。没有安装方向数据前，C 保持 `UNKNOWN` 是正确行为。

## C 到 B 的联调顺序

### 1. 先验证 C 单板

观察端使用当前 Broker 地址订阅完整命名空间。

```powershell
& 'P:\Infrastructure\Mosquitto\mosquitto_sub.exe' -h <BROKER_IP> -p 1883 -u <OBSERVER_USER> -P <OBSERVER_PASSWORD> -t 'sproutsync/v1/#' -q 0 -v
```

检查 C 串口和观察端是否同时满足以下条件。

- `senderId` 为 `C`，`source` 为 `REAL`。
- `telemetry/C` 的 `quality.imu` 与传感器实际质量一致。
- `state/C` 使用 QoS 1，初始状态允许为 `UNKNOWN`。
- `bootId` 与其他板不同，单次启动内 `seq` 单调递增。
- Topic、`kind` 和 `senderId` 互相一致。

### 2. 再验证 B 订阅

B 启动后应报告 `state/C` 和 `event/C` 的 SUBACK。C 发出消息后，B 串口应出现 `source=REAL`、节点为 `C`、序号和观察结果。重复消息、旧序号、retained 消息、陌生 `bootId` 和超时消息不能刷新当前维护观察。

### 3. 最后验证开合状态

将实测阈值接入正式 SDK 构建并确认判定已启用后，执行三次完整开合循环。每次循环都检查以下证据。

1. C 的姿态遥测与实际动作对应。
2. C 只在稳定状态变化时发布 `event/C`。
3. 在 Broker 观察端核对 `eventCode`，再从 B 串口核对对应的接收结果、序号和 `coverState`。
4. 从 C 的启动日志或 MQTT 消息确认 `bootId`，再对齐 Broker 观察端和 B 串口的 `seq` 与时间顺序。
5. C 断电或 Broker 断开后，验证 B 的盖状态观察会失效。

### 4. 接入 B 的执行保护

完成上述消息联调后，再由 B 负责人把有效的 `OPEN` 或维护事件接入本地安全状态机。B 应在维护状态下禁止启动泵，并对已运行的泵执行本地停止或超时保护。这个步骤需要独立的执行器和电源安全评审，当前仓库代码还没有宣称完成。

## SIM 和 REAL 的边界

可以用 `tools/sim-inputs.mjs` 验证 Broker 路由和 B 的消息解析与观察，结果记为 `SIM`。由实体 C 发布且被实体 B 接受的状态消息记录为真机通信证据。盖子安装后的开合动作和执行器保护各自记录实物验收结果。
