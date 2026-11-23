# Contributing to SproutSync

## 分支与合并

- main 是受保护集成分支，禁止日常直接推送、强推和删除。
- 分支使用 feat/<scope>-<topic>、fix/<scope>-<topic>、chore/<scope>-<topic>、docs/<topic>。
- 每个改动通过 PR、至少一名非作者审核、verify 检查和 squash merge。
- 供电、泵、GPIO、B 本地保护、MQTT ACL、协议不兼容变更需要第二位成员书面复核。

## Node.js 运行要求

- 当前统一使用 Node.js `24.22.3`，精确版本以根目录 `.nvmrc` 为准；`package.json` 与锁文件的根包 `engines.node` 保持一致，CI 直接读取 `.nvmrc`。
- 采用单一已验证版本，保证团队与 CI 的环境一致；不维护多个 Node.js 24 子版本。后续 LTS 内部升级时同步上述三个文件并运行验证，脚本和 CI 无需另写版本号。
- npm 要求保持 `>=11.6.1`；本次 Windows 环境为 `11.19.1`。保留 `.npmrc` 的 `engine-strict=true`，不通过关闭检查绕过版本要求。
- 本节是当前运行要求；早期 ADR、评审和草稿中的旧版本保留为历史记录。

## 提交前检查

1. 不把 __AGENT/、docs/raw/、SDK、out/、.bin、.env 或凭据加入暂存区。
2. 检查 git diff --cached、git ls-files 和敏感文件扫描结果。
3. 软件改动运行 npm ci 与 npm run verify；固件改动附 SDK commit、构建命令、产物 SHA-256 和 REAL/SIM 标识。
4. 真实硬件证据必须注明节点 ID、Broker 消息、requestId、Git commit、SDK commit 和固件哈希；模拟器证据不能替代实机证据。

## 固件边界

官方 BearPi SDK 是外部依赖。固件 overlay 只维护项目命名空间、协议、配置模板、受控 BUILD.gn 差异和脚本，不整目录覆盖 SDK，也不执行无提示的 git reset --hard、git clean -fdx 或 rsync --delete。Windows 共享目录只做传输，不在 vboxsf 上编译。

## 注释规约

- 模块、公共函数、导出的 JavaScript 函数和协议头字段使用 Javadoc/Doxygen 风格注释，说明用途、参数、返回值、单位、所有权和失败条件。
- 函数体内的短注释解释设计原因、状态边界或协议约束，不重复代码已经直接表达的动作。
- 修改校验规则、重连策略、传感器换算或消息字段时，同步更新附近注释；不要保留与代码行为不一致的旧说明。
- 不保留大段注释掉的旧代码；未完成事项使用明确的 `TODO:` 或 `FIXME:`，写出待处理内容和原因。
- Java 规约中的 Javadoc 原则沿用到 C/JavaScript，但 Java 专属的命名或异常规则不机械套用到固件 API。

## 证据和安全

B 节点是补光和浇水的最终安全裁决者，必须实现 TTL、去重、最大泵运行时长、冷却、维护保护和失联保守策略。禁止通过 retained MQTT 消息发布危险命令。
