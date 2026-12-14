# B 节点

B 使用 E53_SC1/BH1750 发布 `feedbackLux`，并观察 A/C 消息。输入队列、cJSON 解析、序号和观察状态属于本目录；执行器和安全策略后续也只在 B 节点实现。

B 以 QoS 0 订阅 `sproutsync/v1/telemetry/C`。Broker 必须允许 B 读取该主题。B 串口为已接受的帧打印 `pitchDeg` 和 `rollDeg`，缺失或无效的轴显示为 `null`。倾角与 C 的盖状态和事件分别记录。
