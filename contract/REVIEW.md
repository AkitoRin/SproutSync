# v0.6 对照与未冻结事项

本文件是给评审和后续开发看的；初学时先阅读上一级的 <code>contract/README.md</code>。

## 已发现的差异与处理

| 范围 | 原始草案的问题 | 当前处理 |
| --- | --- | --- |
| 信封 | 草案 Schema 没有关闭未知顶层字段。 | 每种消息分支使用 <code>unevaluatedProperties: false</code>。 |
| data | 只检查非空对象，错误类型和任意字段可能通过。 | telemetry、state、event、command、ack 分别定义业务字段和类型。 |
| 遥测 | lux、土壤、空气、反馈光照、姿态字段没有完整类型约束。 | Schema 增加数值、百分比、null 和发送节点约束。 |
| quality | 只有枚举，null 值与质量字段没有关联。 | Ajv 校验质量枚举；Node 语义校验 null 值对应的 quality key。 |
| state/event | 状态枚举主要依赖手写判断。 | Schema 校验 safetyMode、pumpMode、lightOn、coverState 等字段。 |
| command/ack | durationMs、ttlMs 和回执字段没有完整进入 Schema。 | WATER_ONCE 要求正数 durationMs 和 ttlMs；ack 定义 action/status/reason/actual duration/safety state。 |
| Topic 与身份 | Schema 无法把 JSON 和实际 Topic 一起比较。 | validateMessage(topic, message) 负责比较 kind、Topic 后缀、senderId、targetNodeId。 |

## 当前权限设计

- A 发布自己的 telemetry/state/event。
- B 发布自己的 telemetry/state/event/ack，并订阅 telemetry/A、state/C、event/C、command/B。
- C 发布自己的 telemetry/state/event。
- SERVER 发布 command/B，并订阅设备遥测、状态、事件和 ack/B。

这只是映射方案。真正生效需要 Mosquitto 的认证身份、acl_file 和 Broker 重载；仓库内的 <code>mosquitto-acl.md</code> 没有被安装。

## v0.6 中暂不冻结的事项

- availability/LWT 和 Will payload；
- 最终 QoS、Retain、Clean Session/会话设置；
- bootId 持久化、去重和重放保护；
- UTC 时钟同步、命令挑战和时间新鲜度；
- 各动作的完整参数、固件硬上限和危险命令裁决；
- eventCode、faultCode 的完整枚举；
- C99 使用的具体 JSON 库和自动代码生成流程。

这些项目不能由当前离线 Schema 或 ACL 表自动解决。
