# Contributing to SproutSync

## 分支与合并

- main 是受保护集成分支，禁止日常直接推送、强推和删除。
- 分支使用 feat/<scope>-<topic>、fix/<scope>-<topic>、chore/<scope>-<topic>、docs/<topic>。
- 每个改动通过 PR、至少一名非作者审核、verify 检查和 squash merge。
- 供电、泵、GPIO、B 本地保护、MQTT ACL、协议不兼容变更需要第二位成员书面复核。

## 提交前检查

1. 不把 __AGENT/、docs/raw/、SDK、out/、.bin、.env 或凭据加入暂存区。
2. 检查 git diff --cached、git ls-files 和敏感文件扫描结果。
3. 软件改动运行 npm ci 与 npm run verify；固件改动附 SDK commit、构建命令、产物 SHA-256 和 REAL/SIM 标识。
4. 真实硬件证据必须注明节点 ID、Broker 消息、requestId、Git commit、SDK commit 和固件哈希；模拟器证据不能替代实机证据。

## 固件边界

官方 BearPi SDK 是外部依赖。固件 overlay 只维护项目命名空间、协议、配置模板、受控 BUILD.gn 差异和脚本，不整目录覆盖 SDK，也不执行无提示的 git reset --hard、git clean -fdx 或 rsync --delete。Windows 共享目录只做传输，不在 vboxsf 上编译。

## 证据和安全

B 节点是补光和浇水的最终安全裁决者，必须实现 TTL、去重、最大泵运行时长、冷却、维护保护和失联保守策略。禁止通过 retained MQTT 消息发布危险命令。
