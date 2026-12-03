# SproutSync B 节点与真实入库交接（更新于 2026-11-23）

本文记录最新可复核状态，供团队和后续 GPT 交接。不包含 Wi-Fi 或 MQTT 密码，不替代飞书正式协议。

## 已经真实验证的结果

- B 是 E53_SC1，读取 BH1750 真实光照，Topic 为 `sproutsync/v1/telemetry/B`。
- 2026-11-16 用户重新烧录了 `feedbackLux` 版本；截图 payload 已通过 Ajv 和 Topic 校验。
- 2026-11-17 用户让 Windows 回到同一手机热点、启动已有 Mosquitto，并复位 B。
- 后端收到 `boot-b-12 / seq=0 / source=REAL / feedbackLux=163.3333282470703 / quality.feedbackLux=ok`。
- 新消息实际经过 MQTT → contract → SQLite → Fastify HTTP，结果保存在项目根目录 `data/sproutsync.sqlite`。
- 原验收 Node 进程退出后，另一个 Node 进程重新打开数据库并通过 HTTP 200 查询到同一条 REAL 记录。
- 本轮未发布模拟 REAL 消息，没有执行 command、灯或水泵动作。

本机首轮证据位于被忽略的 `__AGENT/scratch/real-ingress-2026-11-17T13-25-36-784Z/result.json`。最新可复现脚本第二次收到同一 boot 的 `seq=4`、`uptimeMs=453780`，并自动创建独立 Node 进程取得 HTTP 200；报告位于 `__AGENT/scratch/real-ingress-2026-11-17T13-31-35-015Z/result.json`。两次数据均为 163.3333282470703 lux。

固件 SHA-256、SDK 现场 commit 和完整串口日志仍待补；不能拿旧固件文件哈希关联这次消息。

## 本轮实际修改

| 范围 | 行为 |
|---|---|
| 后端 MQTT | telemetry 请求 QoS0，state/event 请求 QoS1；核对 SUBACK，保留 retain/qos/dup |
| SQLite | 事务、统一 receipt、历史与当前投影分开、REAL/SIM 隔离、乱序与重复不刷新观察 |
| 会话 | 陌生 boot 只列为候选；本机对照串口确认，事务内记录审计并退休旧会话；不自动选最新 |
| REST | 默认只查 REAL；观察超时与连接状态分开，未授予控制可信度 |
| contract | 修正 B 的 null 光照质量键，Ajv 声明为运行依赖 |
| B 固件源码 | state/C、event/C 请求 QoS1；检查 SUBACK grant；接收日志有长度和控制字符边界 |
| Profile | A/B 共用通信代码；C 未有驱动时阻止构建 |

订阅/时序修复固件曾实际交叉编译成功（816904 bytes，SHA-256 `5bbe188f0854da82f9733587348878dcea4a1664043cce22f063abb91568cf49`）。2026-11-18 用户重新烧录后的串口显示 B 的订阅 grant 为 0/1/1、REAL `feedbackLux` 与约 10 秒递增 seq；尚未取得 A/C 真机接收证据。

本轮进一步完成：

- `sproutsync_boot.c/.h` 用 SDK TRNG 生成 128 位启动随机标识，替换 Tick。已核对 Cipher 在应用入口前初始化；失败停止发布，不回退 Tick/rand，不写 NV。重连复用本次 bootId。
- 本机会话 CLI 要求明确节点、bootId、预期原 active、预期 seq 和现场依据；只接受 30 秒内的原始非 retained 消息且无身份冲突。重复/迟到低序号不能刷新确认窗口。
- 选择会话、退休旧 active 和其他候选、更新摘要、写入 `session_confirmations` 在同一事务内完成；摘要时间取原消息接收时间。旧 state 不随确认升格，后续 state 必须超过确认序号。
- 对照用户串口与实时入库，已确认 `boot-b-37`，原 `boot-b-12` 退休；HTTP 显示活跃编号更新、无候选冲突。证据在本机 `__AGENT/sessions/evidence/2026-11-18-session-confirmation/`，不公开上传原始记录。

随机 bootId 新固件已在同一固定 SDK commit `275854412f9d3f1b8fae62aeef25b81095b449ac` 实际编译成功，退出码 0；817128 bytes，SHA-256 `3d5a847eb632a75a0878c24663926b4950f58c46a77d0ef121c3c5bc0841060c`。13 个公共文件及回传 bin 哈希一致。本轮直接覆盖公共源码，未读取或修改 Ubuntu 私有凭据、未新增源码备份。用户随后自行烧录，已完成下述真实验证；构建清单与 `hardware-verification.json` 在本机 `__AGENT/sessions/evidence/2026-11-18-b-trng/`。

## 随机 bootId 与当前会话的真实验证

- 用户两次复位分别得到 `boot-b-7e781783f43285e588944b1599388688`、`boot-b-c434c93d9c6baa9377c6b85dc8518e77`，格式正确且互不相同。
- 服务端分别收到 3 条（seq=0..2）、17 条（seq=0..16）REAL 非 retained 遥测；所有记录重新通过契约校验，第二会话的 SQLite 与 HTTP 光照查询一致。
- 随后发生网络中断，未用过期消息绕过 30 秒窗口。用户恢复网络后 RESET，并明确核对当前串口为 `boot-b-489d0b4ae47a5cd596bd28e779b98d68`。
- 服务端在新消息 seq=15 处确认该会话，审计编号 2；`boot-b-37` 和前两次候选退休，原始历史全部保留。HTTP 当时 `stale=false`、`sessionConflict=false`，REAL `feedbackLux` 持续入库。
- 独立 Node 进程重新打开 SQLite，确认审计、当前会话和历史仍在，`PRAGMA quick_check=ok`。此处是独立数据库进程验证，没有把它描述为新一次 Fastify 整体重启验收。

本轮随机启动标识及本机人工确认可标记 REAL 通过。没有回读芯片固件哈希，也不能由两次编号不同宣称随机源统计质量或绝对唯一性。

## 2026-11-23 热点地址变更与 B 接收固件

手机热点未由用户主动修改，但 DHCP 重新分配后 Windows 和 B 取得了新的局域网地址。旧 Mosquitto listener、后端 `.env` 和 B 私有固件配置仍指向旧地址，因此 Wi-Fi 成功而 MQTT TCP 失败；现场地址只保存在本机私有配置和忽略的证据中。

本轮已将三处开发配置统一为当前联调 Broker 地址，Mosquitto 当前监听和后端 `/health` 均已恢复；实际热点地址只保存在本机私有配置和忽略的证据中。Ubuntu 私有配置只修改 Broker 主机宏，Wi-Fi 凭据、认证文件和 ACL 未改动。

加入 B 的 A/C 接收队列、固定 SDK cJSON 解析和只观察状态后重新编译：allinone **828360 bytes**，SHA-256 `2762b502fbfcc81ea32e72f8fd15ba83ad903b3638239210d356c360b8aa5c10`。已回传并覆盖本机 `C:\Users\leovo\OneDrive\Desktop\BearPi\Hi3861_wifiiot_app_allinone.bin`。用户需要重新烧录；Agent 未执行 HiBurn。

三板联调前置：A、B、C 必须连接同一热点/可信局域网和同一 Broker；每块板使用独立 MQTT 账号、client ID、senderId 和 Topic。先验证各自 REAL 发布，再验证 B 收到 `telemetry/A`、`state/C`、`event/C`；没有 A/C 实物时用 `tools/sim-inputs.mjs`，必须标记 SIM，不能把 SIM 结果写成三板 REAL。

## 模拟与自动化测试

- contract：9 项通过。
- backend：32 项单元/存储/HTTP 测试通过，含新会话确认、过期/未来消息、并发确认、身份冲突、迟到 state 和审计失败回滚。
- 独立回环 Mosquitto 集成：1 项通过，输入为 SIM，包括 retained、QoS1 state、乱序、重复和文件重开。
- 主机 C99：A/B 构建、回调边界、随机 API 成功/失败/全零/边界缓冲和重连保持 bootId/seq 通过；C/多角色/无角色按预期拒绝编译。
- `node_modules/` 正常保留并由 Git 忽略，不再每次测试后清理。

## 仍然未完成

1. 随机 bootId 已完成本轮两次复位验证；同次启动中断网重连保持 bootId、seq 不归零仍待专项实测。恢复网络后按 RESET 属于新启动，不能代替该项。
2. 人工确认流程已实现并用于本机排障；自动可信重启确认仍需协议设计，随机编号不提供时间先后或防重放证明。
3. 2026-11-19 至 23 已在 Windows 源码新增 B 有界队列、真实 cJSON 输入校验和只观察状态；主机测试覆盖核心边界。固定 SDK 最新编译成功，allinone 828360 bytes，SHA-256 `2762b502fbfcc81ea32e72f8fd15ba83ad903b3638239210d356c360b8aa5c10`，回传并覆盖本机 BearPi 目录；用户已烧录并确认 B 连接当前 Broker，SIM → 实体 B 的 A/C 接收日志仍待验证。
4. A/C 实体固件、C 的 MPU6050 由相应成员开发，三板联合验收未完成。
5. LWT、可信生成时间、远程命令时效与执行器安全机制未实施。
6. SQLite 当前状态的 30 秒窗口只表示服务端观察时间，不证明物理安全或在线。
7. 本机会话确认只解决展示摘要选择，不代表控制安全；没有 HTTP 写接口或新增 MQTT 消息类型。

## 下一次用户需要操作

上一轮随机 bootId 固件的传输、编译、烧录和会话确认已经完成。2026-11-23 的 B 接收处理已通过 WinSCP 传到 Ubuntu，并用固定 SDK 编译；新 bin 已回传到本机 BearPi 目录，用户已烧录并确认 MQTT 连接。电脑可用 `tools/sim-inputs.mjs` 发送明确标记 SIM 的 A/C 场景，操作及预期日志见 `firmware/README.md` 文末。

成功后应看到三项订阅确认：telemetry/A granted=0、state/C granted=1、event/C granted=1。A/C 若用 SIM 发布者测试接收，必须标 SIM；有 RX 日志不等于完成契约、本地状态判断或真实三板联动。

后端启动、查询和复验命令见 `backend/README.md`。本轮没有 Git 暂存、提交、推送、合并，没有更改现有 Broker 认证、防火墙或校园网络配置。
