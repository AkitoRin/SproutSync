# SproutSync 工程约束

## 项目事实

- 项目是 BearPi-HM Nano 三板 AI 植物养成舱，交付目标为 2026-12-17。
- P0 包括三板通信、A/SC1 光照与土壤/环境遥测、B/SC1 补光与泵安全、C/SC2 维护保护、真实自动浇水和 Web 闭环。
- GitHub AkitoRin/SproutSync 是唯一正式源码仓库，采用 Monorepo。
- 官方 SDK 是固定 commit 的外部上游；只提交 firmware overlay、契约、脚本、配置、测试和证据。
- 先读 ADR-002 和 ADR-003；本机正式工作区是 Windows 桌面 `SproutSync/`，不是 P 盘临时副本。任何写操作先确认绝对路径、Git remote 和工作树状态，不覆盖已有内容。
- Windows 桌面路径虽然含 OneDrive 字样，但其同步已停用，该目录就是正式项目根目录；不得因路径名称擅自迁移。P 盘历史副本在用户单独审核确认前不得删除；原有 BearPi/Ubuntu 学习工程也不得删除或重置。
- 不提交 docs/raw/、__AGENT/、SDK、out/、.bin、凭据和私人 Agent 日志。
- node_modules/ 是正常项目依赖，日常开发、测试和运行时保留，由 Git 忽略；不得作为 Agent 临时文件清理，只有用户明确要求清理或依赖修复确有需要时才处理。
- 不在 VirtualBox 共享目录上编译；不把 SIM 当作 REAL。
- M0 初始化未完成前，不得声称 m0-repo-ready 或产品 P0 已完成。
