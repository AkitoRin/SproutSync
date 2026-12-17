# B 节点

B 使用 E53_SC1/BH1750 发布 `feedbackLux`。继电器 K1 控制水泵，K2 控制补光，接线和触发极性配置见 [B 私有配置示例](../../config/sproutsync_private_config.h.example)。控制任务每 20 ms 检查安全条件，按单调 tick 计量泵脉冲、互斥死区和冷却期。BH1750 采样与 MQTT 使用各自的任务。

无舱单盆版允许 `coverState=UNKNOWN`，但手动和自动浇水都要求 C 最近一次有效的直立状态。B 只接受已接纳 REAL 会话的新 `state/C`，要求 `quality.imu` 和 `quality.potTilt` 均为 `ok`、`safetyMode=NORMAL`、`faultCode=NONE`，并带有非 OPEN 的盖状态。缺少确认时 B 上报 `INIT`，拒绝码为 `REJECTED_POT_UNCONFIRMED`。启动、断线、会话冲突、无效姿态或自接收起满 1800 ms 未续期时，停止浇水并取消排队中的脉冲。重复报文、保留消息、角度和单独的扶正事件都不能续期。

C 的 `POT_TIPPED` 事件或持续倾倒状态会锁定泵和补光，直到收到新鲜的直立状态。显式开盖也会锁定两路，直到收到有效的 `CLOSED`。解除急停不能绕过上述条件。解除锁定后重新判断环境光，不重放旧的手动开灯请求。有盖版另设 `SPROUTSYNC_REQUIRE_CLOSED_COVER=1`，要求明确且新鲜的 `CLOSED` 才能启动水泵。

只有 REAL 观测驱动执行器。补光优先使用新鲜的 A 板照度，再回退到 B 最近有效的 `feedbackLux`。自动浇水使用连续两秒有效的低湿观测。每次关泵后，下一次自动脉冲需要冷却结束后收到的新样本。

自动浇水时长 `waterDurationSec` 默认为 5 秒，可设为 5–60 整秒。手动 `WATER_ONCE` 传入 5000–60000 毫秒的整秒值，仅影响本次。两者共用 60 秒本地上限和从实际关泵算起的至少 60 秒冷却。调整规则不会延长正在执行的浇水。重启后先按本地默认值运行，在应用内确认 B 的新会话时重新同步已保存的规则。

自动浇水中失去有效土壤数据会停泵。手动浇水中若直立确认失效，B 停泵并返回 `ABORTED_POT_UNCONFIRMED`。若同一会话相邻有效姿态帧到达间隔与队列耗时之和达到 1800 ms，串口输出 `[SproutSync][POT]`，可对照 `senderGapMs`（C 上报间隔）、`arrivalGapMs`（B 收到的间隔）和 `queueMs`（B 队列耗时）定位延迟。

B 订阅 `command/B`，以 QoS 1 发布非 retained 的 `ack/B` 和 `state/B`，并随每次十秒遥测周期发布状态。有效的 UTC 时钟用于校验命令在到达前的时效。本地排队和泵启动前的 TTL 检查始终使用单调 tick。RTC 尚未同步时，TTL 从接收时计量，retained 和最近 16 条请求的去重保护仍生效。

B 以 QoS 0 订阅 `sproutsync/v1/telemetry/C`。Broker 必须允许 B 读取该主题。B 串口为已接受的帧打印 `pitchDeg` 和 `rollDeg`，缺失或无效的轴显示为 `null`。倾角与 C 的盖状态和事件分别记录。
