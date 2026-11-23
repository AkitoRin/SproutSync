# SproutSync

SproutSync 是面向宿舍、办公室和实验室桌面绿植的 AI 智能养成舱系统。项目使用三块 BearPi-HM Nano RevA02，通过两块 E53_SC1 与一块 E53_SC2 形成可验证的设备通信和安全联动，并逐步接入真实土壤、环境、补光和浇水硬件。

## 当前状态

- 工程阶段：M0 初始化进行中。
- M1-B1：B 节点已通过手机热点连接 Mosquitto，并发布 `feedbackLux` 真实遥测；新版 B 已加入 A/C 消息接收队列、cJSON 校验和只观察状态，A/C 多板联动仍待实机验证。
- 服务端：B 的 REAL 遥测已实际通过 Mosquitto、contract、SQLite 和 HTTP 查询验证；新的 Node 进程重开数据库后仍可查询。最新 B 订阅修复和三板联动仍待实机验证。
- 正式源码仓库：GitHub AkitoRin/SproutSync。
- 组织方式：单仓库 Monorepo；官方 BearPi SDK 作为固定 commit 的外部上游，项目维护 firmware overlay。
- Windows 正式开发工作区位于已停用同步的用户桌面 `SproutSync/`；P 盘误建的初始副本仅临时保留待审核，不作为开发或 Git 操作位置。当前 M0、实机联动及全部 P0 均未宣称完成。
- 交付目标：2026-12-17。

## P0 范围

P0 范围不会因为硬件采购或开发顺序而缩小：三板真实通信；A/SC1 光照、后续土壤湿度和环境温湿度；B/SC1 补光、泵驱动、阈值、去重、TTL、最大运行时长和冷却保护；C/SC2 姿态维护保护；维护状态下 B 停止或禁止危险泵动作；真实遥测、自动补光、自动浇水和 Web 状态/事件反馈；以及可追溯的 REAL/SIM 证据。

现有 SC1 的 BH1750 和板载灯不能替代尚未选型的空气温湿度、土壤湿度传感器；水泵必须经驱动和独立电源，禁止 GPIO 直接带泵。开发顺序不改变 P0 范围。

~~~mermaid
flowchart LR
  A["A 采集节点<br/>SC1 光照/遥测"] --> B["MQTT 3.1.1 Broker"]
  C["C 维护节点<br/>SC2 姿态保护"] --> B
  B --> D["B 执行/安全节点<br/>SC1 补光/泵保护"]
  B --> E["Fastify + SQLite<br/>REST / SSE"]
  E --> F["Vue Web 状态与操作"]
~~~

B 始终拥有补光和浇水的最终执行权。Broker 失联、消息陈旧或维护状态不可信时，B 必须拒绝或停止危险动作。

## 权威边界

| 内容 | 权威位置 |
|---|---|
| 需求范围、正式架构、团队导航 | 飞书项目文档 |
| 源码、协议、迁移、固件 overlay、ADR、测试证据 | 本 GitHub 仓库 |
| Owner、状态、优先级、验收责任 | Trello |
| 本机过程资料 | __AGENT/（不提交） |
| 老师原始模板 | docs/raw/（不提交）|

请先阅读 CONTRIBUTING.md、AGENTS.md 和 `docs/decisions/` 中的 ADR-002、ADR-003；ADR-003 修订本机正式仓库位置。初始 bootstrap 之后，`main` 仅通过审核、CI 和 squash merge 合入。
