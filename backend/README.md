# SproutSync 后端怎么运行

后端把开发板消息变成可查询的历史记录：Mosquitto → mqtt.js → contract 校验 → SQLite → Fastify HTTP。它不发布命令，也不控制水泵、灯或 B 的本地安全状态机。

## 本机启动

首次拉取或锁文件变化时，在项目根目录执行一次 `npm ci`。正常保留 `node_modules/`，后续不用反复安装或清理。

1. 将本目录的 `.env.example` 复制为 `.env`。
2. 在 `.env` 中填写 Windows 热点 IP、SERVER 账号和密码。不要把密码发到聊天、写到源码或提交 Git。
3. 确认 Windows 和 B 在同一个可信热点，现有 Mosquitto 已启动。
4. 在项目根目录执行：

```powershell
npm run start --workspace=@sproutsync/backend
```

服务默认地址为 `http://127.0.0.1:3000`。数据库路径固定为项目根目录的 `data/sproutsync.sqlite`，不会因 npm 的工作目录切换写到 `backend/data/`。`.env`、数据库及其运行文件均被 Git 忽略。

Node.js 24 LTS 使用内置 `node:sqlite`，无需另装数据库服务；运行版本以根目录 `.nvmrc` 为准，当前环境要求见 [CONTRIBUTING.md](../CONTRIBUTING.md#nodejs-运行要求)。进程首次启动会执行版本化 SQL 迁移，后续重启继续打开同一文件，不删除或重建已有历史。

## 可以查询什么

| 请求 | 含义 |
|---|---|
| `GET /health` | 分别显示 MQTT 已连接、订阅已确认和处理错误 |
| `GET /devices` | 默认 REAL 设备的最近观察摘要 |
| `GET /devices/B/telemetry?limit=20` | 默认 REAL 的 B 历史光照，包含质量、uptime、接收时间和 MQTT 元数据 |
| `GET /devices/C/state` | C 最近被接受的状态快照及超时/会话标记 |
| `GET /devices/B/telemetry?source=SIM` | 单独查询 SIM 数据，不与 REAL 混合 |

可在浏览器访问 `http://127.0.0.1:3000/devices/B/telemetry`。查询结果为历史记录，不意味着设备此刻在线。

`/health.mqttConnected` 表示 CONNECT/CONNACK 成功；`subscriptionsReady` 表示全部 SUBACK 授权符合要求。HTTP 可以访问不代表 MQTT 已登录，MQTT 已登录也不代表已收到开发板数据。

## 天气、AI 顾问和养护分析

| 请求 | 参数与行为 |
|---|---|
| `GET /api/v1/weather` | `lat`、`lon` 优先，其次 `city`（默认重庆）。和风实况按两位小数的经纬度缓存 15 分钟。缺少 Key 或查询失败时返回 HTTP 200、`source: "FALLBACK"` 和示例温湿度。 |
| `GET /api/v1/ai/advice` | 接受 `source`（默认 `REAL`）、`plantName`、`species`、`city`、`lat`、`lon`。使用 SQLite 中的 A/B/C 遥测、B/C 状态和天气，按会话序号、观测新鲜度、植物资料和地点缓存 2 分钟。模型不可用时以 HTTP 200 返回规则卡片和 `degraded: true`。 |
| `POST /api/v1/ai/chat` | JSON 包含 `question`，可附 `history`（`user` / `assistant`）、`source`、`plantName`、`species` 和 `weather`。模型结合 SQLite 与最近 6 条对话，回复最多 200 字。模型不可用时以 HTTP 200 返回规则答复和 `degraded: true`。 |
| `GET /api/v1/analytics` | `days` 为 `7` 或 `30`（默认 `7`），`source` 为 `REAL` 或 `SIM`（默认 `REAL`）。按北京时间和服务端接收时间统计，包含今天及窗口内无样本的日期。 |

天气和模型都可选。环境变量见 [`.env.example`](.env.example)。和风使用控制台分配的专属 API Host，模型使用 OpenAI 兼容 Base URL、Key 和模型名。模型请求超时为 10 秒，和风城市解析及实况共享 1.8 秒时限。成功结果才进入缓存。和风已公布契约所用 `/v7/weather/now` 于 2027-06-01 停止服务。[和风 API Host](https://dev.qweather.com/docs/configuration/api-host/) · [弃用公告](https://dev.qweather.com/en/docs/deprecated/)

AI 上下文将过期或质量异常的传感器值置空。规则和模型提示均要求由节点 B 本地裁决硬件动作，遵守开盖联锁、冷却和故障保护。

每日评分公式如下。`note` 记录实际采用的样本数、稳定状态数和扣分原因，`breakdown` 按各项窗口总分计算占比，按窗口天数计算日均分。

- **光照 0–40 分。** 优先取有效 A `lux` 的均值，当天没有有效 A 光照时取有效 B `feedbackLux` 均值。均值除以 3000 lx，再乘 40，封顶并四舍五入。`lux` 为所用均值的整数值。
- **水分 0–40 分。** A 的有效 `soilMoisturePct` 中，30% 到 70%（含端点）的样本占比乘 40，再四舍五入。`soil` 为有效样本均值的整数值。两项遥测均要求对应质量为 `ok`，并排除已知 retained 样本。无有效样本的维度记 0 分，趋势值填 0，由 `note` 标识数据缺失。
- **守护 0–20 分。** B、C 每节点最多 10 分，按稳定状态条数除以当日有 MQTT 元数据的非 retained 状态条数换算，无状态记 0。B 的 `NORMAL`、`MAINT` 和 C 在 `imu: ok` 时的 `OPEN`、`CLOSED` 可计为稳定，故障状态除外。出现故障状态或事件，或者当日相邻状态间隔、末条状态到统计截止的间隔超过观察窗口，该节点最高 5 分。分数反映历史记录。

## 登录、一舱绑定和个人守护规则

下表路径以 `/api/v1` 开头。个人接口需要 `Authorization: Bearer <token>`，登录结果包含 `token`、`expiresAt` 和 `user`。会话自签发起有效 24 小时，退出吊销当前会话。

| 请求 | 请求体与结果 |
|---|---|
| `POST /auth/register` | `{login,password,nickname?}`，登录名去首尾空白并转小写。成功 `201`，重名 `409` |
| `POST /auth/login` | `{login,password}`，错误凭据 `401`，请求过频或密码校验忙时 `429` |
| `POST /auth/wechat` | `{code,nickname?}`，后端用临时 code 向微信换取身份。配置缺失返回 `503 WECHAT_NOT_CONFIGURED` |
| `POST /auth/demo` | 取得共用 SIM 演示账号的会话，关闭时返回 `403` |
| `GET /auth/me` | `{user,authMethod,chamber,plant,careProfile}` |
| `POST /auth/logout` | `{ok:true}` |
| `GET /chambers/current` | `{chamber,plant}`，未绑定时 `chamber:null` |
| `POST /chambers/bind` | `{method,payload,claimCode?,plantName?,species?}`，`method` 为 `nfc`、`qr` 或 `code`。成功返回 `{chamber,plant}` |
| `POST /chambers/unbind` | `{bindingRevision}`，解绑返回 `{ok:true,chamber:null,plant}`，旧版本返回 `409` |
| `PUT /plants/current` | `{plantName,species}`，返回 `{plant}`。档案包含 `plantName`、`species`、`daysTogether`、`updatedAt` |
| `GET /care-profile` | `{values,defaults,limits,revision,applyMode,updatedAt}`。未保存时使用版本 `1`、`updatedAt:null` |
| `PUT /care-profile` | `{values,expectedRevision}`，`values` 包含四个整数规则。成功返回更新后的完整快照 |
| `POST /care-profile/reset` | `{field?,expectedRevision}`，逐项或全部恢复默认。更新和重置遇到版本冲突均返回 `409`，响应携带 `current` |

`005` 迁移预置 `SS-CHAMBER-B01`（REAL）和 `SS-DEMO-B01`（SIM）。绑定 URI 示例为 `sproutsync://bind?chamber=SS-CHAMBER-B01&claim=...`，也可传舱体码或已登记的 NFC UID。UID 忽略冒号、横杠和大小写。绑定返回 B 作为中心节点，以及同源的 A/B/C。解绑后植物与规则仍归原账号。演示账号只能认领 SIM 舱，正式账号也可绑定未占用的 SIM 舱。

设置 `SPROUTSYNC_REAL_CHAMBER_NFC_UID` 后，启动时会同步 REAL 舱的 UID。配置的 `SPROUTSYNC_REAL_CHAMBER_CLAIM_CODE` 自首次加载或换码起有效 15 分钟，认领成功后核销，同码重启仍沿用原有效期。用新码重启可重新发放。非生产环境且未配置认领码时，可用公开演示码 `SPROUT-B01`。公网部署使用 `NODE_ENV=production`、HTTPS 和独立认领码。`SPROUTSYNC_ALLOW_DEMO_AUTH` 留空时按环境取默认值，本地开发启用，生产关闭。微信登录使用模板中的 AppID 和 Secret，正式小程序还需配置 HTTPS 请求合法域名。

守护规则的 `applyMode` 为 `advisory_only`。前端在 5 秒撤销窗口内保留草稿，确认或倒计时结束后提交。带有效 Bearer 的 AI 请求会使用个人植物与规则偏好。匿名请求沿用公开的实验数据接口和现有行为。全程由 B 的本地安全策略裁决硬件动作。

## 网页扫码登录与控制台

以下路径同样以 `/api/v1` 开头。`006` 记录应用会话的签发来源，并新增扫码票据表。迁移前签发的会话在 `/auth/me` 显示 `LEGACY`。

| 请求 | 请求体与结果 |
|---|---|
| `POST /auth/qr/create` | 允许空 JSON，按 IP 限频。返回 `201` 与 `{ticket,pollSecret,confirmCode,expiresAt,qrPayload,wxacodeDataUrl}` |
| `POST /auth/qr/poll` | `{ticket,pollSecret}`。返回 `{state,confirmCode,expiresAt,consumed,scannedByNickname}`。状态可为 `PENDING`、`SCANNED`、`CONFIRMED`、`REJECTED` 或 `EXPIRED` |
| `POST /auth/qr/scan` | `{ticket}` 和小程序 Bearer。首扫锁定账号，同一账号重复扫码得到同一确认码 |
| `POST /auth/qr/confirm`、`POST /auth/qr/reject` | `{ticket}` 和小程序 Bearer。可以直接决定尚未扫描的票据，返回 `{ok:true,state,confirmCode}` |
| `POST /auth/qr/exchange` | `{ticket,pollSecret}`。核销已确认票据并返回 `{token,expiresAt,authMethod:'QR_WEB',user}`，重复领取返回 `409` |
| `GET /console/overview` | 需 Bearer。返回个人资料、MQTT 摘要、A/B/C 观测、派生告警、7 天分析和最近 12 条设备事件或 B/C 状态记录 |
| `GET /console/history?days=7&limit=30` | 需 Bearer。返回 7 或 30 天分析与同窗口最近日志。`limit` 可取 1–200，日志含事件、B/C 状态及遥测 |

票据自创建起 120 秒有效。网页把 `pollSecret` 留在发起页面的内存里，二维码只含 `ticket`。手机和电脑展示相同的四位确认码，用户确认后，网页再调用 `exchange`。SQLite 仅保存轮询密钥和会话 token 的摘要，已确认票据与新网页会话在一笔事务中提交。扫码和控制台响应均标记 `Cache-Control: no-store`。

配置微信 AppID 与 Secret 后，生码使用 `stable_token`，按 `expires_in` 提前 5 分钟刷新并合并并发取凭据的请求。每张票据尝试一次 `getwxacodeunlimit`，微信请求共用 5 秒时限。`SPROUTSYNC_WECHAT_QR_ENV_VERSION` 默认为 `trial`，也可填 `develop` 或 `release`。官方码失败时 `wxacodeDataUrl:null`，页面可通过普通 `qrPayload` 走小程序内扫码。真机需要目标版本内已注册的 `pages/qr-confirm/qr-confirm`。

扫码、确认和拒绝使用 `WECHAT_MINI` 会话。本地未配齐微信凭据时，非生产环境还接受 `PASSWORD` 会话。演示账号始终无法授权网页登录。控制台每次按当前用户查绑定，未绑定时返回 `200` 和 `accessState:'BINDING_REQUIRED'`，设备相关数据为空。已绑定时返回 `accessState:'READY'` 并按 `chamber.source` 查询。开发环境启用演示登录后可查看已绑定 SIM 舱，生产控制台拒绝演示会话。

## Topic、QoS 与接收边界

| 订阅 | 请求 QoS |
|---|---|
| `sproutsync/v1/telemetry/+` | 0 |
| `sproutsync/v1/state/+` | 1 |
| `sproutsync/v1/event/+` | 1 |

每次重连重新订阅并检查实际 grant。拒绝、缺失或降级授权不会报告订阅就绪。入口不接收 command/ack；ACK 和远程控制留待后续阶段。

QoS1 的投递确认不等于数据库提交确认。目前 SQLite 错误会回滚事务并反映到 `/health.mqttError`，但未实现持久收件箱或数据库提交后再 PUBACK 的流程，不能承诺故障下端到端零丢失。

JSON 需为 UTF-8 且不超过 8192 字节。非法 Schema、Topic/身份不一致、过大或错误 JSON 进入隔离记录，不更新设备摘要。REAL/SIM 是 payload 声明，认证后的发布者约束仍依靠现有 Mosquitto 账号和 ACL；JSON 自称 REAL 不构成硬件身份认证。

## 历史和当前状态怎样区分

- `(source, node, boot, seq)` 跨消息类型统一去重；同身份不同内容记录为冲突，不静默覆盖。发送端各消息类型必须共用序号分配器。
- 新收到的合法遥测、状态和事件可以进入历史。重复、较低序号和 retained 不能推进设备的观察时间或全局序号。
- state 投影有自己的序号：更大的 telemetry 序号不会挡住同会话较新的 state；旧 state 不能覆盖新 state。
- retained 只存历史，不当作当前快照，也不刷新在线观察。
- REAL/SIM 分别保存和查询，模拟节点不能覆盖真实节点摘要。
- 已有会话时，未知 boot 先成为 candidate，不自动替换当前会话；存在候选冲突时，原快照标为 stale。可由本机操作者对照串口明确确认，操作方法见下节；没有 HTTP 确认入口，也不自动选择候选。
- `observedFresh` 仅表示服务端在配置窗口内观察过这条消息。默认 30 秒可配置，不代表设备生成时间可信、LWT 在线或合盖已安全确认。`timeTrusted/generatedAtVerified/trustedForControl/safetyConfirmed` 均为 false。

固件已改为硬件随机 bootId，2026-11-18 两次复位的不同编号及真实入库已验证，本机会话人工确认也已实测。可信时间/挑战机制、LWT 和 B 本地安全判断尚未完成。因此当前接口用于展示和排障，不授予执行器启动许可。

## 开发板重启后，怎样确认新会话

bootId 相当于“这次开机的编号”。随机编号不包含时间先后；后端仅凭陌生编号，无法区分刚重启的设备和迟到的旧报文。因此先保存历史，等本机操作者对照串口后再切换设备摘要。

在项目根目录列出 B 的真实会话：

```powershell
npm run session:list --workspace=@sproutsync/backend -- --node B
```

对照串口 `[BOOT] node=B bootId=...` 找到 `candidate`；记录它的 `bootId`、`highestSeq`，以及原 `active` 的 bootId。确认时必须明确填写这些值和现场依据。下面为填写形式，尖括号内容须替换：

```powershell
npm run session:confirm --workspace=@sproutsync/backend -- --node B --boot '<串口中的新 bootId>' --expected-active '<原 active 的 bootId；没有则填 none>' --expected-seq <刚核对的 highestSeq> --evidence '已对照本次复位串口，节点 B 与新 bootId 一致'
```

确认要求该序号对应的原始消息在最近 30 秒内收到、不是 retained，且该会话没有身份内容冲突。等待过久、序号已变化或 active 已改变时会拒绝；重新列出并核对后操作。重复投递和迟到的低序号不能延长这个窗口。不要仅凭列表中“最后出现”的会话确认，更不要把设备密码写进 `evidence`。

切换、退休旧会话、更新摘要、写入 `session_confirmations` 审计在同一事务中完成；审计记录保存操作者、现场依据和原始接收时间。确认不会把旧 state 升格为当前快照；之后只有超过确认序号的新 state 才可建立快照。REAL/SIM 分开操作，模拟验证需显式加 `--source SIM`。

这是本机排障用的人工会话选择，不是自动重启认证，也不能证明历史 `CLOSED` 仍然安全。重启可信确认的自动化需要另行设计，当前不增加 MQTT 消息类型或控制接口。

## 如何验证

日常执行：

```powershell
npm run verify
```

除单元测试外，可指定本机已有 Mosquitto 做独立回环集成测试：

```powershell
$env:SPROUTSYNC_TEST_MOSQUITTO_PATH = 'P:\Infrastructure\Mosquitto\mosquitto.exe'
npm test --workspace=@sproutsync/backend
```

它只创建回环监听的临时 Broker，输出写入 `__AGENT/scratch/`，不改现有 Windows 服务。输入标为 SIM，不能替代真实开发板验收。没有设置该变量时，这项外部集成测试明确跳过，其他测试仍执行。

真实 B 被动验收：

```powershell
npm run verify:real --workspace=@sproutsync/backend
```

它不发布测试消息；只等待本轮新到达的 REAL/B、非 retained、quality=ok 遥测，再关闭并重开服务查询同一数据库。需空闲 HTTP 端口 3000。结果写到 `__AGENT/scratch/real-ingress-*/result.json`，不向公共源码写入密码。

## 当前验收状态（更新于 2026-11-18）

用户保持热点连接并复位 B 后，真实 Broker 向后端交付 `feedbackLux=163.3333282470703`、`source=REAL`、`quality.feedbackLux=ok` 的消息。该消息经过 contract 校验写入 SQLite，HTTP 查询成功；原验收进程退出后，新的 Node 进程重开数据库并通过 HTTP 200 查询到相同记录。

这是最初 B → Broker → 服务端 → SQLite → HTTP 的真实数据证据，不能单独证明后来的固件修改。2026-11-18 新增验证见下文；A/C 三板联动、传感器校准和整个 M1 仍未完成。

2026-11-18 用户串口截图已显示 B 的三项订阅 grant 为 0/1/1、REAL `feedbackLux` 和递增 seq。当时已通过本机确认流程把 `boot-b-37` 从候选切为活跃，原 `boot-b-12` 退休。

随后用户烧录随机 bootId 固件，两次复位分别为 `boot-b-7e781783f43285e588944b1599388688` 和 `boot-b-c434c93d9c6baa9377c6b85dc8518e77`；对应 3 条和 17 条 REAL 记录均通过契约校验，SQLite 与 HTTP 数据一致。网络中断后用户再次 RESET，明确核对当前串口为 `boot-b-489d0b4ae47a5cd596bd28e779b98d68`。服务端核对新消息后在 seq=15 完成人工确认，审计编号 2，旧 active 和两次候选退休，历史保留；HTTP 当时为 `stale=false`、`sessionConflict=false`。另一个 Node 进程重开 SQLite 后仍能读到确认审计与会话选择。

原始证据保存在本机忽略目录 `__AGENT/sessions/evidence/2026-11-18-b-trng/hardware-verification.json`。这证明本轮真实复位及人工选择流程，尚未自动认证重启来源，也未验证同次启动中的自动重连或物理安全状态。
