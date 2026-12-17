# SproutSync 后端怎么运行

后端接收开发板上报，通过契约校验写入 SQLite，并提供 Fastify HTTP 查询。已绑定真实舱体的用户可以向 B 下发命令并查询回执。水泵、补光和急停的实际执行由 B 的本地安全状态机裁决。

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

`/health.mqttConnected` 表示 CONNECT/CONNACK 成功，`subscriptionsReady` 表示全部 SUBACK 授权符合要求，`commandHandling` 显示命令功能为 `enabled`。通过命令查询接口查看设备回执。

## 天气、AI 顾问和养护分析

| 请求 | 参数与行为 |
|---|---|
| `GET /api/v1/weather` | `lat`、`lon` 优先，其次 `city`（默认重庆）。和风实况按两位小数的经纬度缓存 15 分钟。缺少 Key 或查询失败时返回 HTTP 200、`source: "FALLBACK"` 和示例温湿度。 |
| `GET /api/v1/ai/advice` | 接受 `source`（默认 `REAL`）、`plantName`、`species`、`city`、`lat`、`lon`。使用 SQLite 中的 A/B/C 遥测、B/C 状态和天气，按会话序号、观测新鲜度、植物资料和地点缓存 2 分钟。模型不可用时以 HTTP 200 返回规则卡片和 `degraded: true`。 |
| `POST /api/v1/ai/chat` | JSON 包含 `question`，可附 `history`（`user` / `assistant`）、`source`、`plantName`、`species` 和 `weather`。模型结合 SQLite 与最近 6 条对话，回复最多 200 字。模型不可用时以 HTTP 200 返回规则答复和 `degraded: true`。 |
| `GET /api/v1/analytics` | `days` 为 `7` 或 `30`（默认 `7`），`source` 为 `REAL` 或 `SIM`（默认 `REAL`）。按北京时间和服务端接收时间统计，包含今天及窗口内无样本的日期。 |

天气和模型都可选。环境变量见 [`.env.example`](.env.example)。和风使用控制台分配的专属 API Host，模型使用 OpenAI 兼容 Base URL、Key 和模型名。模型请求超时为 10 秒，和风城市解析及实况共享 1.8 秒时限。成功结果才进入缓存。和风已公布契约所用 `/v7/weather/now` 于 2027-06-01 停止服务。[和风 API Host](https://dev.qweather.com/docs/configuration/api-host/) · [弃用公告](https://dev.qweather.com/en/docs/deprecated/)

AI 上下文将过期或质量异常的传感器值置空。A 板新鲜上报 `quality.soil = calibrating` 时保留 `soilRaw`，湿度百分比仍为空。规则和模型提示均要求由节点 B 本地裁决硬件动作，遵守开盖联锁、冷却和故障保护。

每日评分公式如下。`note` 记录实际采用的样本数、稳定状态数和扣分原因，`breakdown` 按各项窗口总分计算占比，按窗口天数计算日均分。

- **光照 0–40 分。** 优先取有效 A `lux` 的均值，当天没有有效 A 光照时取有效 B `feedbackLux` 均值。均值除以 3000 lx，再乘 40，封顶并四舍五入。`lux` 为所用均值的整数值。
- **水分 0–40 分。** A 的有效 `soilMoisturePct` 中，30% 到 70%（含端点）的样本占比乘 40，再四舍五入。`soil` 为有效样本均值的整数值。两项遥测均要求对应质量为 `ok`，并排除已知 retained 样本。无有效样本的维度记 0 分，趋势值填 0，由 `note` 标识数据缺失。
- **守护 0–20 分。** B、C 每节点最多 10 分，按稳定状态条数除以当日有 MQTT 元数据的非 retained 状态条数换算，无状态记 0。B 的 `NORMAL`、`MAINT` 和 C 在 `imu: ok` 时的 `OPEN`、`CLOSED` 可计为稳定，故障状态除外。出现故障状态或事件，或者当日相邻状态间隔、末条状态到统计截止的间隔超过观察窗口，该节点最高 5 分。分数反映历史记录。

## 增强园艺顾问与养护记录

启动时通过 `010_ai_chat_and_memory.sql` 增量迁移。旧版建议和聊天仍使用上表中的协议。增强接口以 `/api/v1` 为前缀，个人请求沿用 `Authorization: Bearer <token>`。实机或个人 SIM 的数据范围取当前用户、来源、舱、绑定版本和植物建档时间。统计从窗口、绑定、建档三者中最晚的时刻算起，按北京时间分日，接口时间为 ISO UTC。

| 请求 | 调用约定 |
| --- | --- |
| `GET /care/history?days=14&limit=30&source=REAL` | `days` 可选 7、14、30，默认 7。`limit` 为 1–100，默认 30，仅裁剪按时间倒序的 `events`。另含 `accessState, source, windowDays, observedDays, asOf, summary`。 |
| `GET /ai/advice?view=enhanced` | 可传 `source, plantName, species, city, lat, lon`。返回 `whisper, cards, model, degraded` 和下文通用字段。天气和模型共用 12 秒总预算。 |
| `POST /ai/chat?view=enhanced` | JSON 必填 `question`，最多 2000 字。可带 `conversationId, clientTurnId, history, source, plantName, species, weather`。返回 `conversationId, messageId, reply, model, degraded, finishReason, memoryCandidates` 和通用字段，回答最多 800 个 Unicode 码点。 |
| `POST /ai/chat/stream` | 同一请求体，响应为下文的 SSE。首段和相邻增量等待上限 15 秒，模型总时限 60 秒。 |
| `GET /ai/conversations`、`POST /ai/conversations` | GET 返回 `{conversations}`。POST 可用空请求体、`{}` 或 `{title}`，返回 `{conversation}`。关闭聊天历史后创建会话返回 409。 |
| `GET /ai/conversations/:id/messages`、`DELETE /ai/conversations/:id` | 消息按 `seq` 升序返回 `{conversation, messages}`。删除会话同时删除其未确认候选，保留已确认记忆。删除成功统一返回 `{ok:true}`。 |
| `GET /ai/memories`、`POST /ai/memories` | GET 返回 `{memories}`。POST 接收 `{content, memoryKey?}`，内容 1–120 字，同键更新，立即启用，返回 `{memory}`。 |
| `PATCH /ai/memories/:id`、`DELETE /ai/memories/:id` | PATCH 至少传 `content` 或 `status` 之一。使用 `active` 确认，`disabled` 停用或忽略，返回 `{memory}`。 |
| `GET /ai/preferences`、`PATCH /ai/preferences` | 直接返回 `{historyEnabled, memoryEnabled, autoSuggestMemory}`，个人绑定默认全开。PATCH 传任意非空布尔子集。关闭开关保留可管理的已有数据，删除需调用对应 DELETE。 |

增强回答通用字段为 `source, asOf, applyMode, evidence, actions`。`applyMode` 固定为 `advisory_only`。依据项有 `id, kind, title, source, asOf, value, unit, summary`，按类别附带 `nodeId, observedAt, sampleCount, observedDays, windowDays, completed, rejected` 等。`actions` 为后端白名单生成的 `{type,label,target}`，最多三项。`VIEW_HISTORY, VIEW_ANALYTICS, VIEW_DEVICE, VIEW_CALIBRATION, VIEW_CARE_PROFILE` 只作导航。`OPEN_WATER_CONFIRM, OPEN_LIGHT_CONTROL` 仅提示打开已有确认界面。历史消息里的按钮可能过时，打开后应重新获取当前设备状态。所有 AI 路由均不下发命令。

`accessState` 为 `READY` 时可读取个人记录。匿名 `AUTH_REQUIRED`、公共 `DEMO`、未绑定 `BINDING_REQUIRED` 返回空记录和空列表，偏好全关，聊天的 `conversationId` 为 `null`。显式无效凭据返回 401。请求来源与绑定不符时，记录页返回 `SOURCE_MISMATCH` 和空列表，增强问答返回 403。个人账号使用真实绑定的来源，忽略客户端对已有植物档案的覆盖。

`summary` 包含窗口汇总、`last7, previous7, trend, habitProfile`。只有 7 天时后两个对比字段 `previous7, trend` 为 `null`。土壤舒适率为 0–1 比例。日评分沿用上面的公式，均分只计算有观测的日期，并提供完整天数。A 光照和土壤各自需两周每周至少 3 个有效日才能给出变化值。B 的参考照度可补当天均值，不参与 A 的变化率。`habitProfile.watering` 区分请求、完成、拒绝、中止与未确认，只统计匹配当前归属的 B 回执。`lighting` 的观测时长只累加同一启动会话且在观察窗口内连续亮灯的间隔。泵运行观测单列，不能与命令回执相加。

### 流式事件与重试

每条帧的字节格式为 `event: chat\ndata: <ASCII JSON>\n\n`，所有非 ASCII 字符均按 UTF-16 单元转义。拼接网络分片后按空行分帧，再对 `data: ` 后的内容执行 `JSON.parse`。空闲时每 10 秒发送注释 `: ping\n\n`。代理应关闭缓冲和响应变换，保留 SSE 响应头以及已有的来源策略。

1. `context` 提供 `conversationId, messageId, label, asOf`。`thinking` 提供 `label, evidenceCount, evidence`，阶段标签描述工作进度。
2. 依次拼接 `delta.text`。上游在首段前失败会改用 `local-rules`，各段均标记 `degraded:true`。首段后中断只发终止事件 `error`，包含 `code, message, retryable`。连接已断开时不再尝试写入。
3. 可选 `memory` 提供 `status: pending` 和 `candidate: {id,memoryKey,content}`。只有 PATCH 确认后才作为长期记忆使用。`done` 携带完整结果元数据，正文由增量拼接。每个事件均有从 1 递增的 `seq`。
4. 在首帧前，鉴权、参数和并发错误通过 HTTP 状态码返回。开启历史时，每一轮生成独立的 `clientTurnId`，网络重试保留原值，流式和普通接口共用。完成后原样重放已保存内容，更新仍待确认的候选列表。并发返回 `409 TURN_IN_PROGRESS`，同 ID 不同问题返回 `409 TURN_ID_CONFLICT`。已中断的请求返回 `409 TURN_INTERRUPTED`，重新提问需新 ID。

每位用户最多 20 个会话，30 天无活动后过期。每会话保留最近 100 条消息，完成的最近 5 轮和最多 500 字的旧问题摘要可带入模型。中断的回答不进入后续模型上下文。幂等范围限于仍保留的轮次。长期记忆最多 12 条（含停用），另有最多 5 条待确认候选，7 天过期。关闭历史后可使用客户端近期 `history` 继续临时对话。启用模型时，脱敏后的上下文、选择的对话内容和已启用记忆会发送到配置的模型提供方，请勿在问答与记忆中填写凭据。

## 登录、一舱绑定和个人守护规则

下表路径以 `/api/v1` 开头。登录结果包含 `token`、`expiresAt` 和 `user`。需要认证的个人操作使用 `Authorization: Bearer <token>`。会话自签发起有效 24 小时，退出吊销当前会话。

| 请求 | 请求体与结果 |
|---|---|
| `POST /auth/register` | `{login,password,nickname?}`，登录名去首尾空白并转小写。成功 `201`，重名 `409` |
| `POST /auth/login` | `{login,password}`，错误凭据 `401`，请求过频或密码校验忙时 `429` |
| `POST /auth/wechat` | `{code,nickname?}`，后端用临时 code 向微信换取身份。配置缺失返回 `503 WECHAT_NOT_CONFIGURED` |
| `POST /auth/demo` | 取得共用 SIM 演示账号的会话，关闭时返回 `403` |
| `GET /auth/me` | `{user,authMethod,chamber,plant,careProfile}` |
| `PUT /auth/profile` | 需 Bearer。`{nickname?,avatarDataUrl?}` 至少提供一项，返回 `{user}`。昵称去首尾空白后为 1–40 个字符。`avatarDataUrl:null` 清除头像 |
| `GET /auth/avatar/:userId` | 公开读取头像。返回图像字节及匹配的 `Content-Type`、`X-Content-Type-Options: nosniff` 和 `Cache-Control: public, max-age=3600`。用户或头像不存在时返回 `404` |
| `POST /auth/logout` | `{ok:true}` |
| `GET /chambers/current` | `{chamber,plant}`，未绑定时 `chamber:null` |
| `POST /chambers/bind` | `{method,payload,claimCode?,plantName?,species?}`，`method` 为 `nfc`、`qr` 或 `code`。成功返回 `{chamber,plant}` |
| `POST /chambers/unbind` | `{bindingRevision}`，解绑返回 `{ok:true,chamber:null,plant}`，旧版本返回 `409` |
| `PUT /plants/current` | `{plantName,species}`，返回 `{plant}`。档案包含 `plantName`、`species`、`plantedAt`、`daysTogether`、`updatedAt` |
| `GET /care-profile` | `{values,defaults,limits,revision,applyMode,updatedAt}`。未保存时使用版本 `1`、`updatedAt:null` |
| `PUT /care-profile` | `{values,expectedRevision}`，`values` 包含四个整数规则。成功返回更新后的完整快照 |
| `POST /care-profile/reset` | `{field?,expectedRevision}`，逐项或全部恢复默认。更新和重置遇到版本冲突均返回 `409`，响应携带 `current` |

账号响应中的 `user.avatarUrl` 为带内容哈希的相对路径，没有头像时为 `null`。头像上传接受 Base64 编码的 PNG、JPEG 或 WebP Data URL，解码上限为 256 KiB，类型标记须与图像文件头匹配。无效图片返回 `400 INVALID_AVATAR`。演示账号修改头像或昵称时返回 `403 DEMO_PROFILE_FORBIDDEN`。

`008` 迁移用舱体绑定时间回填已有植物的 `plantedAt`，未绑定时使用原 `updatedAt`。新档案以首次保存时间为准，更新名称或品种时保留该时间。`daysTogether` 按中国日历日（UTC+8）计算，建档当天为 1，次日为 2。

`005` 迁移预置 `SS-CHAMBER-B01`（REAL）和 `SS-DEMO-B01`（SIM）。绑定 URI 示例为 `sproutsync://bind?chamber=SS-CHAMBER-B01&claim=...`，也可传舱体码或已登记的 NFC UID。UID 忽略冒号、横杠和大小写。绑定返回 B 作为中心节点，以及同源的 A/B/C。解绑后植物与规则仍归原账号。演示账号只能认领 SIM 舱，正式账号也可绑定未占用的 SIM 舱。

设置 `SPROUTSYNC_REAL_CHAMBER_NFC_UID` 后，启动时会同步 REAL 舱的 UID。配置的 `SPROUTSYNC_REAL_CHAMBER_CLAIM_CODE` 自首次加载或换码起有效 15 分钟，认领成功后核销，同码重启仍沿用原有效期。用新码重启可重新发放。非生产环境且未配置认领码时，可用公开演示码 `SPROUT-B01`。公网部署使用 `NODE_ENV=production`、HTTPS 和独立认领码。`SPROUTSYNC_ALLOW_DEMO_AUTH` 留空时按环境取默认值，本地开发启用，生产关闭。微信登录使用模板中的 AppID 和 Secret，正式小程序还需配置 HTTPS 请求合法域名。

守护规则快照和个性化 AI 响应沿用 `applyMode: "advisory_only"`。已绑定真实舱体的用户更新或重置规则后，后端在 MQTT 在线时尝试向 B 发布 `UPDATE_CONFIG`，同步当前四项规则。保存无需等待发布确认或设备回执。`deviceSyncRequestId` 可用于查询下发结果，离线时为 `null`，规则保存仍返回 `200`。

`009` 迁移将原先 1–3 秒的上限改为自动浇水时长 `waterDurationSec`。旧档案统一从 5 秒开始，保留其余规则、版本号和更新时间。时长允许 5–60 整秒，`waterCooldownSec` 仍为 60–600 秒，按整分钟调整。B 板从实际停泵开始计冷却，手动与自动共用。

## B 板远程控制

下列 `/api/v1` 接口需要有效 Bearer、非演示账号及已绑定的 REAL 舱 `SS-CHAMBER-B01`。未绑定与 SIM 舱分别返回 `403 CHAMBER_NOT_BOUND` 和 `403 SIM_CHAMBER_NO_HARDWARE`。下发时 MQTT 离线返回 `503 MQTT_NOT_CONNECTED`，历史查询仍可用。

| 请求 | 请求体与行为 |
|---|---|
| `POST /commands/water` | `{durationMs?,origin?}`。下发 `WATER_ONCE`，时长为 5000–60000 毫秒，必须是 1000 的整数倍。省略时使用已保存的 `waterDurationSec`，显式时长仅本次生效 |
| `POST /commands/light` | `{lightOn,durationMs?,autoResume?,origin?}`。下发 `SET_LIGHT`，可选时长为 1000–86400000 毫秒。`autoResume:true` 下发 `UPDATE_CONFIG` 并设置 `autoLight:true` |
| `POST /commands/stop` | `{resume?,origin?}`。下发 `STOP_ALL`，`resume:true` 下发 `UPDATE_CONFIG` 并设置 `clearStop:true` |
| `GET /commands/:requestId` | 返回当前舱体的一条命令记录，包含 `command`、`ack`、状态、原因码、实际时长和服务端时间戳 |
| `GET /commands?limit=20` | 返回 `{commands}`，按下发时间从新到旧列出当前舱体记录。`limit` 允许 1–200 |

手动命令的 `origin` 可取 `MP` 或 `WEB`，默认为 `WEB`。命令以 `pending` 入库，随后发布到 `sproutsync/v1/command/B`，使用 QoS 1、8 秒 TTL 和 `retain:false`。TTL 约束启动前的等待时间，已启动的泵由 B 板本地计时。首条匹配的 B 回执入库后返回 `200`，请读取记录中的 `status` 判断执行结果。等待 2.5 秒无回执时返回 `202` 与 `status:"pending"`，后续回执到达时仍会入库。已结束的记录保留终态。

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
| `sproutsync/v1/ack/B` | 1 |

每次重连重新订阅并检查实际 grant。拒绝、缺失或降级授权不会报告订阅就绪。ACK 写入与其他设备上报共用序号去重和冲突审计。只有非 retained 的 REAL/B 回执能更新匹配请求 ID 及动作的命令记录。设备观察摘要继续使用遥测、状态和事件。

QoS1 的投递确认不等于数据库提交确认。目前 SQLite 错误会回滚事务并反映到 `/health.mqttError`，但未实现持久收件箱或数据库提交后再 PUBACK 的流程，不能承诺故障下端到端零丢失。

JSON 需为 UTF-8 且不超过 8192 字节。非法 Schema、Topic/身份不一致、过大或错误 JSON 进入隔离记录，不更新设备摘要。REAL/SIM 是 payload 声明，认证后的发布者约束仍依靠现有 Mosquitto 账号和 ACL；JSON 自称 REAL 不构成硬件身份认证。

## 历史和当前状态怎样区分

- `(source, node, boot, seq)` 跨消息类型统一去重；同身份不同内容记录为冲突，不静默覆盖。发送端各消息类型必须共用序号分配器。
- 新收到的合法遥测、状态和事件可以进入历史。重复、较低序号和 retained 不能推进设备的观察时间或全局序号。
- state 投影有自己的序号：更大的 telemetry 序号不会挡住同会话较新的 state；旧 state 不能覆盖新 state。
- retained 只存历史，不当作当前快照，也不刷新在线观察。
- REAL/SIM 分别保存和查询，模拟节点不能覆盖真实节点摘要。
- 已有会话时，未知 boot 先保存为 candidate。存在候选会话时原快照标为 stale，等待舱体用户通过 HTTP 显式确认，或由本机操作者对照串口使用 CLI 确认。
- `observedFresh` 仅表示服务端在配置窗口内观察过这条消息。默认 30 秒可配置，不代表设备生成时间可信、LWT 在线或合盖已安全确认。`timeTrusted/generatedAtVerified/trustedForControl/safetyConfirmed` 均为 false。

固件已改为硬件随机 bootId，2026-11-18 两次复位的不同编号及真实入库已验证，本机会话人工确认也已实测。该流程的观察标记供展示和排障使用。执行器按 B 本地策略处理收到的命令。

## 开发板重启后，怎样确认新会话

bootId 是本次开机的随机编号。后端先记录候选并保留当前会话，等待显式确认。

| 请求 | 结果 |
|---|---|
| `GET /api/v1/devices/sessions` | 返回 A/B/C 的 `active` 会话摘要、`freshCandidates` 和 `hasPendingRebootCandidates` |
| `POST /api/v1/devices/sessions/confirm-online` | 可传 `{nodes?,evidence?}`。默认检查 A/B/C，按节点选择最新合格候选，在同一事务内更新会话和摘要并写审计。返回每个节点的 `results` 及 `deviceSyncRequestId` |

两个接口均使用与远程命令相同的 REAL 舱体鉴权。候选须在最近 60 秒内收到最高序号对应的非 retained 实时报文，且整个会话没有身份内容冲突。后端以 `user:<id>` 记录操作者和依据。成功升格至少一块板且 MQTT 在线时，后端尝试向 B 下发 `UPDATE_CONFIG`，设置 `acceptNewSessions:true`。本次确认包含 B 时，配置中同时带上当前账号的四项守护规则，恢复重启前保存的自动浇水时长等设置。`GET /devices` 和 `GET /api/v1/console/overview` 带有 `hasFreshCandidate`、`candidateBootId` 和 `candidateLastSeenAt`。确认后的摘要仍按配置的观察窗口判断新鲜度，状态快照等待确认序号之后的新状态。

### 本机 CLI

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

CLI 是本机排障入口。现场操作员通过串口提供证据，B 继续独立判断执行器安全。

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

回环测试启动独立的临时 Broker，使用 SIM 遥测及模拟 B 回执验证发布、入库和重启后查询，结束后清理临时文件。实体开发板验收单独进行。没有设置该变量时，这项外部集成测试跳过。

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
