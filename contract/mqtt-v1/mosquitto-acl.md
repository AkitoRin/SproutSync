# A/B/C/SERVER ACL review artifact

这只是权限映射方案，本任务没有把它安装到 Mosquitto。
Mosquitto 必须先认证客户端身份；下面的 `user` 名称是认证后的用户名或映射身份，不是从 JSON payload 中读取的值。

| identity | publish | subscribe |
| --- | --- | --- |
| A | `telemetry/A`, `state/A`, `event/A` | none required by v0.6 |
| B | `telemetry/B`, `state/B`, `event/B`, `ack/B` | `telemetry/A`, `telemetry/C`, `state/C`, `event/C`, `command/B` |
| C | `telemetry/C`, `state/C`, `event/C` | none required by v0.6 |
| SERVER | `command/B` | `telemetry/+`, `state/+`, `event/+`, `ack/B` |

完整 Topic 前缀是 `sproutsync/v1/`。设备只能发布自己的设备后缀。`command/B` 是特殊情况：后缀表示目标，而 JSON 中的 `senderId` 必须是 `SERVER`。Broker ACL 决定哪个认证客户端可以发布或订阅；JSON 校验器仍然会检查信封并交叉核对 Topic。

## Mosquitto ACL 配置形状

```conf
user A
topic write sproutsync/v1/telemetry/A
topic write sproutsync/v1/state/A
topic write sproutsync/v1/event/A

user B
topic write sproutsync/v1/telemetry/B
topic write sproutsync/v1/state/B
topic write sproutsync/v1/event/B
topic write sproutsync/v1/ack/B
topic read sproutsync/v1/telemetry/A
topic read sproutsync/v1/telemetry/C
topic read sproutsync/v1/state/C
topic read sproutsync/v1/event/C
topic read sproutsync/v1/command/B

user C
topic write sproutsync/v1/telemetry/C
topic write sproutsync/v1/state/C
topic write sproutsync/v1/event/C

user SERVER
topic write sproutsync/v1/command/B
topic read sproutsync/v1/telemetry/+
topic read sproutsync/v1/state/+
topic read sproutsync/v1/event/+
topic read sproutsync/v1/ack/B
```

对于匹配用户 ACL 中没有列出的 Topic，Mosquitto 应拒绝访问。`user` 身份、TLS/客户端证书映射、密码存储和匿名访问设置都应放在本契约包之外。启用硬件动作前，应通过 Broker 侧授权测试验证实际生效的 ACL。
