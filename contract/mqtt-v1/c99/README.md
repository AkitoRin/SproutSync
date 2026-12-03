# C99 和 Node.js 共用同一份线上协议

JSON Schema 是线上协议的权威定义。C99 固件不需要内嵌完整的 JSON Schema 2020-12 解释器，而应使用轻量 JSON 编解码器和 [`sproutsync_mqtt_v1.h`](sproutsync_mqtt_v1.h) 中的常量，在发布或接收消息前执行相同的必填字段、枚举值、整数范围以及 Topic/sender 规则。

建议使用固定宽度的 C 类型：

- `seq`、`uptimeMs`、`issuedAtMs`、`ttlMs`、`durationMs`、`actualDurationMs` 使用 `uint64_t`；
- 如果数值会以 JavaScript JSON number 表示，拒绝大于 `SPROUTSYNC_MAX_SAFE_JSON_INTEGER` 的值；
- 使用 UTF-8 JSON key，并严格采用头文件中的拼写；
- `bootId` 和 `requestId` 使用字符串或定长缓冲区，并检查不能为空。

null 与 quality 的关联规则也必须保持一致。例如，`soilMoisturePct` 为 null 时，`quality` 对象必须包含 `soil` key。头文件提供字段名，固件校验器负责执行这个关系。

## 复用 fixtures

1. C99 单元测试使用头文件常量构造消息，并序列化为 JSON。
2. JSON 规范化后与 `../fixtures/` 中的对应文件比较，或直接交给 Node 校验器。
3. Node 的 Ajv 2020-12 校验器检查同一批合法和非法 fixture。
4. C 测试也应覆盖同样的错误：缺少必填字段、错误枚举、错误数值类型/范围、null 缺少 quality，以及 Topic 后缀与 `senderId` 不一致。

这样可以形成两层检查：C 测试发现编解码器和本地安全逻辑错误，Node 测试发现相对于完整 Schema 的线上结构回归。两者都不能替代 Mosquitto 认证/ACL，也不能解决尚未冻结的新鲜度、LWT、重放和危险命令规则。
