# SproutSync 公共通信协议包：先看这里

这不是一个已经连上 MQTT 的完整应用，而是一套**先在本地检查消息格式**的协议文件。你可以把它理解成“通信合同”：在设备、后端和 Broker 真正互相发送数据以前，先约定消息长什么样、哪些字段必须有、哪些值不允许出现。

设计依据是[飞书《02｜系统架构设计-改》v0.6 第三章](https://vcnz63kdqrtj.feishu.cn/docx/McKddoOOtov06rxb2hfcwrWhnje)。

## 当前接入状态（很重要）

目前这个目录是一个**私有的 npm workspace 契约包**，名字是 <code>@sproutsync/contract</code>。根目录的 npm workspace 会在 <code>node_modules/@sproutsync/contract</code> 建立本地链接，因此其他 Node.js 包以后可以这样引用它：

~~~js
import {validateMessage} from '@sproutsync/contract/mqtt-v1/validate.mjs';
~~~

但是，当前仓库还没有真正接入：

- <code>backend/package.json</code> 没有声明它的业务依赖，backend 代码没有 import 它；
- <code>frontend/package.json</code> 没有声明它的业务依赖；
- <code>firmware/applications/SproutSync/src/sproutsync_main.c</code> 目前只打印启动文字，没有 include C99 协议头，也没有 MQTT 客户端；
- 没有 Node.js MQTT 发布/订阅服务、HTTP 路由、数据库写入或执行器调用。

所以目前它确实主要承担三件事：**定义消息合同、验证消息、用 fixtures 做回归测试**。它已经包含一些业务语义（例如 telemetry/state/event/command/ack、WATER_ONCE、quality、Topic 和 senderId 的关系），但这些语义还没有被接到真正的后端收发和设备执行流程上。

要让它真正服务业务，后续至少要有三条接线：

1. backend 的 MQTT 入站处理调用 <code>validateMessage(topic, payload)</code>，通过后才写数据库或更新状态；
2. backend 的命令发布器使用同一套 command fixture/字段定义，并在发布前验证；
3. firmware 使用 <code>c99/sproutsync_mqtt_v1.h</code> 和同样的字段/枚举规则生成 telemetry、state、event、ack。

这三条目前都没有实施，本轮也没有自动添加 MQTT 联网或执行器动作。

## 先记住 4 个词

- **Broker**：MQTT 的中转站。设备把消息交给 Broker，其他客户端从 Broker 订阅消息。它类似邮局，不负责理解每条 JSON 的业务含义。
- **Topic**：消息地址，例如 <code>sproutsync/v1/telemetry/A</code>。它不是文件名，而是 MQTT 的路由名。
- **Payload**：消息正文。本项目使用 JSON，例如 <code>{"kind":"telemetry", ...}</code>。
- **ACL**：Broker 的“门卫名单”。它规定某个已经登录的客户端可以往哪些 Topic 发布、可以从哪些 Topic 订阅。

<code>senderId</code> 是 JSON 正文里的“自称是谁”；ACL 使用的是 Broker 认证后的客户端身份。只写 <code>"senderId": "B"</code>，不能证明发送者真的是 B。

## 先运行本地检查

在 PowerShell 中进入仓库目录：

~~~powershell
cd C:\Users\leovo\OneDrive\Desktop\SproutSync
~~~

运行全部契约测试：

~~~powershell
npm test --workspace=@sproutsync/contract
~~~

看到 <code>8 tests</code> 且全部 <code>pass</code>，表示当前合法和非法样例都按预期被识别。

也可以只检查一条消息：

~~~powershell
node contract/mqtt-v1/check-fixture.mjs contract/mqtt-v1/fixtures/telemetry-A.valid.json sproutsync/v1/telemetry/A
~~~

预期输出：

~~~text
PASS: 消息符合当前契约
~~~

再检查一条故意缺少 <code>quality</code> 的错误样例：

~~~powershell
node contract/mqtt-v1/check-fixture.mjs contract/mqtt-v1/fixtures/telemetry-A.missing-quality.invalid.json sproutsync/v1/telemetry/A
~~~

预期输出是 <code>FAIL</code>，后面会列出缺少的字段。这两个命令只读本地 JSON，不会连接 Broker，也不会操作执行器。

## 一条消息到底怎么看

先打开[telemetry-A.valid.json](mqtt-v1/fixtures/telemetry-A.valid.json)。它对应的 Topic 是：

~~~text
sproutsync/v1/telemetry/A
~~~

可以按下面的方式读：

~~~json
{
  "schemaVersion": 1,
  "kind": "telemetry",
  "senderId": "A",
  "bootId": "boot-a-0007",
  "seq": 12,
  "uptimeMs": 8500,
  "source": "REAL",
  "quality": { "lux": "ok" },
  "data": { "lux": 35 }
}
~~~

- <code>schemaVersion</code>：协议版本，现在是 <code>1</code>。
- <code>kind</code>：消息类别，这里是 <code>telemetry</code>（遥测）。它必须和 Topic 中的 <code>telemetry</code> 一致。
- <code>senderId</code>：消息声称来自 A。因为这是设备上行消息，Topic 最后的 <code>A</code> 也必须是 A。
- <code>bootId</code>、<code>seq</code>、<code>uptimeMs</code>：设备本次启动会话的标识、序号和相对运行时间。<code>uptimeMs</code> 不是北京时间。
- <code>source</code>：输入来源是实际硬件 <code>REAL</code> 还是模拟数据 <code>SIM</code>。
- <code>quality</code>：数据质量。<code>lux: ok</code> 表示这次光照值可用。
- <code>data</code>：真正的业务数据，这里是光照 <code>lux: 35</code>。

命令的例子在[command-B.valid.json](mqtt-v1/fixtures/command-B.valid.json)：

~~~text
Topic: sproutsync/v1/command/B
senderId: SERVER
targetNodeId: B
~~~

这里 Topic 最后的 <code>B</code> 是**目标设备**，不是发送者。所以命令由 <code>SERVER</code> 发送，<code>targetNodeId</code> 是 <code>B</code>。这是本项目最容易混淆的一条规则。

## 每个文件负责什么

| 文件 | 你可以把它理解成 |
| --- | --- |
| [message.schema.json](mqtt-v1/message.schema.json) | 机器可执行的表格：字段、类型、必填项和枚举值 |
| [validate.mjs](mqtt-v1/validate.mjs) | 检查程序：先执行 Schema，再检查 Topic 和 <code>senderId</code> 的关系 |
| [check-fixture.mjs](mqtt-v1/check-fixture.mjs) | 让你手动检查一条 JSON 样例的命令行入口 |
| [topics.mjs](mqtt-v1/topics.mjs) | 解析 Topic，并记录谁可以发布/订阅哪些地址 |
| [fixtures/](mqtt-v1/fixtures/) | 故意写好的正确消息和错误消息 |
| [protocol.test.mjs](test/protocol.test.mjs) | 自动化测试：确认正确的通过、错误的失败 |
| [mosquitto-acl.md](mqtt-v1/mosquitto-acl.md) | Mosquitto ACL 的配置示例；不是当前 Broker 配置 |
| [c99/](mqtt-v1/c99/) | C99 固件和 Node.js 共用的字段名、枚举名和测试办法 |

### message.schema.json 做什么

它是 JSON Schema 2020-12 文件，不是 MQTT 配置。它检查“这份 JSON 的形状对不对”，例如：

- <code>schemaVersion</code> 必须是 <code>1</code>；
- <code>kind</code> 必须是五种消息之一；
- <code>seq</code>、<code>uptimeMs</code> 必须是非负整数；
- <code>source</code> 只能是 <code>REAL</code> 或 <code>SIM</code>；
- <code>state</code> 中的 <code>safetyMode</code> 不能写成不存在的 <code>BROKEN</code>；
- 不允许偷偷增加没有约定的字段。

它不能单独知道消息实际发布到了哪个 Topic，所以 Topic 关系由 <code>validate.mjs</code> 补充检查。

### validate.mjs 做什么

文件开头使用 Ajv 的 2020-12 实现：

~~~js
const ajv = new Ajv2020({allErrors: true, strict: true, ...});
export const validateSchema = ajv.compile(schema);
~~~

<code>validateMessage(topic, message)</code> 中有两类检查：

~~~js
if (!validateSchema(message)) errors.push(...schemaErrors());
~~~

这是真正执行 Schema 的地方，不是简单地调用 <code>JSON.parse</code>。

~~~js
need(message.kind === info.kind, 'kind must match Topic');
need(message.senderId === info.id, 'senderId must match Topic');
~~~

这两条是 Schema 不方便表达的跨对象关系：把“消息正文”与“Topic 地址”放在一起比较。

### topics.mjs 做什么

<code>parseTopic()</code> 把：

~~~text
sproutsync/v1/telemetry/A
~~~

拆成：

~~~text
kind = telemetry
id = A
identityRole = sender
~~~

而：

~~~text
sproutsync/v1/command/B
~~~

会被标记为：

~~~text
kind = command
id = B
identityRole = target
~~~

同一个文件里的 <code>PUBLISH_INTENT</code>、<code>SUBSCRIBE_INTENT</code> 和 <code>ACL_MATRIX</code> 是权限设计表，不会自动改变 Broker 权限。

## Broker ACL 到底是什么

假设已经通过用户名、密码或证书登录 Broker。Mosquitto ACL 可以写：

~~~conf
user B
topic write sproutsync/v1/telemetry/B
topic write sproutsync/v1/state/B
topic write sproutsync/v1/event/B
topic write sproutsync/v1/ack/B
topic read sproutsync/v1/command/B
~~~

逐行解释：

- <code>user B</code>：下面的规则属于已经认证为 B 的客户端。
- <code>topic write ...</code>：B 可以发布到这些 Topic。
- <code>topic read ...</code>：B 可以订阅 command/B。
- 没写进去的 Topic，默认不应授予 B 权限。

这就像门卫检查“登录身份 B 能不能进这个房间”。JSON 里的 <code>senderId</code> 只是房间里一张纸条，不能替代门卫。

[mosquitto-acl.md](mqtt-v1/mosquitto-acl.md) 目前只是本项目提出的权限方案。它不会因为放在 Git 仓库里就自动生效；Mosquitto 必须在自己的配置中启用 <code>acl_file</code>，并且还要有认证方式。这个任务没有改 Broker 配置。

## Broker 现在是否启动

Broker 是否启动和 <code>contract/</code> 是否通过测试是两件事。用下面命令查看：

~~~powershell
Get-Service -Name mosquitto
Get-NetTCPConnection -State Listen -LocalPort 1883
~~~

本次检查时观察到本机 Mosquitto 服务为 <code>Running</code>，<code>127.0.0.1:1883</code> 正在监听。<code>1883</code> 是本机未加 TLS 的 MQTT 端口。检查过程中没有发布任何 SproutSync 消息，也没有启动或停止服务。

## 当前没有做的事情

- 没有让 SproutSync 的 Node.js 代码自动连接 Broker；
- 没有发布真实 MQTT 消息；
- 没有让 B 执行水泵或补光动作；
- 没有安装或启用 <code>mosquitto-acl.md</code>；
- 没有实现 availability/LWT、时间新鲜度、重放保护和危险命令裁决。

如果你想继续下一步，应该先选一个很小的目标，例如“只用本机 Broker 做一条无危险的测试消息收发”，再单独设计连接参数、客户端身份和测试 Topic。

高级的 v0.6 对照表放在[REVIEW.md](REVIEW.md)，初学时可以先不看。
