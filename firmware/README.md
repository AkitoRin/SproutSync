# 固件

<code>firmware/</code> 保存 SproutSync 自己维护的开发板源码和 SDK 接入记录。官方 BearPi SDK、工具链、<code>out/</code> 和烧录产物不放在 Windows 项目中。

## M1-B1 当前入口

应用源码位于 <code>firmware/applications/SproutSync/</code>：

~~~text
SproutSync/
├── BUILD.gn
├── common/                 # A/B/C 共用的通信、身份和运行基础设施
├── boards/                 # 按扩展板组织的传感器驱动
├── nodes/                  # 按节点组织的业务逻辑
├── config/                 # 私有配置模板（真实配置不提交）
└── README.md
~~~

实现使用固定 SDK 基线中的官方示例 API：

- Wi-Fi STA：D2/D5 的 <code>wifi_device.h</code>、DHCP 和 <code>wlan0</code>；
- MQTT：D5 的 Eclipse Paho MQTT C 客户端，MQTT 3.1.1，telemetry 使用 QoS 0、非 retained；
- BH1750：C3 <code>E53_SC1.c</code> 的 I2C1、GPIO0/1、地址 <code>0x23</code> 和 <code>raw / 1.2</code> 换算；
- JSON：SDK 自带 <code>third_party/cJSON</code>；公共线上字段定义位于 <code>common/protocol/</code>，B 的输入解析器位于 <code>nodes/B/</code>。

## 私有配置

先复制：

~~~sh
cp applications/SproutSync/config/sproutsync_private_config.h.example applications/SproutSync/config/sproutsync_private_config.h
~~~

只在 Ubuntu 私有 SDK 工作区填写：

- 手机热点 SSID 和密码；
- Windows Broker 在热点局域网中的 IP；
- MQTT 用户名和密码（如果 Broker 启用认证）；
- 选择一个节点构建身份：当前 B 使用 <code>SPROUTSYNC_NODE_PROFILE_B</code>；A 构建时改为 <code>SPROUTSYNC_NODE_PROFILE_A</code>。C 当前有 MPU6050 遥测与 UNKNOWN 状态编码，需使用自己的账号配置并单独构建，详见应用目录 README。
- 与节点身份匹配的 MQTT client ID、用户名和密码；例如 B 使用 <code>sproutsync-B</code> 和 B 账户。

真实 <code>config/sproutsync_private_config.h</code> 已被 <code>.gitignore</code> 排除，不能复制回公共仓库。

## 当前消息

设备只发布：

~~~text
sproutsync/v1/telemetry/B
~~~

消息包含：

- <code>schemaVersion: 1</code>
- <code>kind: telemetry</code>
- <code>senderId: B</code>
- <code>bootId</code>
- <code>seq</code>
- <code>uptimeMs</code>
- <code>source: REAL</code>
- <code>quality.feedbackLux</code>
- <code>data.feedbackLux</code>

本阶段不订阅 <code>command/B</code>，不发送命令，不操作水泵、补光或其他执行器。
B 源码订阅 <code>telemetry/A</code>（QoS0）、<code>state/C</code> 和 <code>event/C</code>（QoS1），并核对 SUBACK 实际授权。2026-11-18 已烧录版本完成订阅与接收日志基础；2026-11-19 新增队列、JSON 校验和只观察状态，详见文末“B 接收 A/C 消息”。本轮新源码已在固定 SDK 编译成功并回传，须由用户重新烧录；不能沿用前一版本的 REAL 结论；A/C 真实消息接收仍待联调。

## Windows 项目与 Ubuntu SDK

Windows 项目是源码来源。Ubuntu 专用 SDK 是编译工作区。使用 WinSCP 将下面的 Windows 目录复制到 Ubuntu 的 SDK 目录中：

~~~text
Windows
C:\Users\leovo\OneDrive\Desktop\SproutSync\firmware\applications\SproutSync\

Ubuntu
/home/bearpi/project/bearpi-hm_nano-sproutsync/applications/SproutSync/
~~~

不要恢复 <code>sync_overlay.py</code>，不要覆盖 SDK 其他目录，也不要在共享目录上编译。

在 Ubuntu 中：

~~~sh
cd /home/bearpi/project/bearpi-hm_nano-sproutsync
export PATH="$HOME/gn:$HOME/ninja:$HOME/gcc_riscv32/bin:$PATH"
python build.py BearPi-HM_Nano
~~~

预期产物：

~~~text
out/BearPi-HM_Nano/Hi3861_wifiiot_app_allinone.bin
~~~

烧录前要记录固件版本、SDK commit 和产物 SHA-256。当前 B 的 <code>feedbackLux</code> 版本已经重新烧录，用户提供的串口与 Broker 截图显示 <code>source: REAL</code> 的 <code>feedbackLux</code> 已到达 <code>telemetry/B</code>，对应脱敏 payload 已用 contract 校验通过。完整 SDK commit、固件 SHA-256 和原始串口日志仍需补入正式证据。

## Windows Broker 受限方案（只提供方案，未实施）

当前 Windows Mosquitto 已经在本机运行，但单板要访问它，Broker 必须监听 Windows 在手机热点上的局域网地址。建议后续只开放一个受限 MQTT 监听器：

~~~conf
listener 1883 <WINDOWS_HOTSPOT_IP>
allow_anonymous false
password_file <PRIVATE_PASSWORD_FILE>
acl_file <PRIVATE_ACL_FILE>
~~~

ACL 只给节点 B 写入：

~~~conf
user B
topic write sproutsync/v1/telemetry/B
~~~

Windows 防火墙只允许手机热点/可信局域网网段访问该端口；不把命令 Topic 授予 B。上述配置需要先确认当前 Mosquitto 服务的实际配置路径、认证文件和防火墙配置，本轮不自动修改。

## 运行验证顺序

1. Windows Mosquitto 先准备一个受限的局域网监听地址和认证方案；本轮不自动改服务。
2. 在手机热点和 Windows 上确认互相可达，并把 Windows 热点侧 IP 写入私有配置。
3. 在 Windows 先运行：

~~~powershell
& 'P:\Infrastructure\Mosquitto\mosquitto_sub.exe' -h 0.0.0.0 -p 1883 -t 'sproutsync/v1/telemetry/B' -q 0 -v
~~~

实际订阅时把 <code>0.0.0.0</code> 替换成 Windows 在手机热点上的实际地址，并按认证配置加入用户名/密码参数。

4. 烧录后打开串口，确认顺序包含 <code>Wi-Fi</code>、<code>DHCP bound</code>、<code>BH1750</code>、<code>MQTT connected</code> 和 <code>publish</code>。
5. 将收到的 JSON 保存为 REAL 硬件证据，再用 <code>contract</code> 的 Node.js 校验器检查。

本阶段的“成功”必须是开发板真实传感器读数通过网络到达 Broker；模拟 JSON、Node.js 代发和本地 fixture 不能代替这个验收。

三块板的身份、Topic、Broker 位置和分阶段验收见[M1-B1 多板联调计划](../docs/m1-b1-multiboard-test-plan.md)。

## 本轮 B 固件验收清单（2026-11-17）

旧的 feedbackLux 固件已经完成真实后端入库验收；下面步骤验证的是新加入的订阅修复，不能混用为同一份固件证据。

1. 用 WinSCP 将 Windows 的 `firmware/applications/SproutSync/` 复制到 Ubuntu 专用 SDK 的 `applications/SproutSync/`。只覆盖公共源码，不删除或用 `.example` 覆盖已有 `config/sproutsync_private_config.h`。
2. 在 Ubuntu 私有配置中确认只启用 `#define SPROUTSYNC_NODE_PROFILE_B 1`，使用 B 账号、B 密码、`sproutsync-B` client ID；Broker 地址必须仍与手机热点中 Windows 的地址一致。
3. 在 Ubuntu 执行下面的命令。构建失败时停下，不把旧的 bin 当成本轮新产物。

```sh
cd /home/bearpi/project/bearpi-hm_nano-sproutsync
git rev-parse HEAD
export PATH="$HOME/gn:$HOME/ninja:$HOME/gcc_riscv32/bin:$PATH"
python build.py BearPi-HM_Nano
echo $?
sha256sum out/BearPi-HM_Nano/Hi3861_wifiiot_app_allinone.bin
```

4. 仅在 `BUILD SUCCESS` 且退出码为 0 后，用 WinSCP 回传这份 allinone 文件到自己选定的本机烧录产物目录（不要放项目根目录）。在 Windows 用 `Get-FileHash -Algorithm SHA256 -LiteralPath '<实际的 bin 绝对路径>'` 核对与 Ubuntu 相同。
5. HiBurn 选择匹配哈希的 allinone，烧录用 921600。完成后关闭 HiBurn，串口用 115200、8-N-1、无流控并复位。
6. 核对启动 `node=B`、三项 `subscribed` 和 `feedbackLux` 发布。

```text
subscribed topic=sproutsync/v1/telemetry/A granted=0
subscribed topic=sproutsync/v1/state/C granted=1
subscribed topic=sproutsync/v1/event/C granted=1
publish topic=sproutsync/v1/telemetry/B rc=0
```

7. A/C 真实开发板发布时，观察 B 的 `[MQTT][RX] observe-only`、正确 Topic、QoS 和 payload。长消息会标记截断；SIM 发布者只能验证接收路径，不能称作三板 REAL。B 当前不会把 RX 日志当作执行器启动许可。

主机替身测试可用本机已有 GCC 运行：

```powershell
& ./firmware/test/host/run.ps1 -Compiler '<本机 gcc.exe 的绝对路径>'
```

它覆盖 A/B 编译角色、SUBACK 拒绝/降级、接收缓冲区和日志长度边界；输出仅在 `__AGENT/scratch/firmware-host-tests/`。它不能替代上述固定 SDK 交叉编译、烧录和真机 MQTT 验收。

本轮追加修复：Hi3861 SDK 的 tick 为 100 Hz，不能把 `osDelay(100)` 当作 100 ms。采样任务已改成根据真实运行毫秒截止时间等待，目标周期为 10 秒；5 秒重连等待也做了 tick 换算，DHCP 使用实际 1 秒等待。主机测试覆盖 100/1000 Hz 与网络立即返回两种情况。

实际构建结果：`BUILD SUCCESS`、退出码 0、allinone 大小 816904 bytes；SHA-256 为 `5bbe188f0854da82f9733587348878dcea4a1664043cce22f063abb91568cf49`。Windows 与 Ubuntu 11 个公共应用文件的 SHA-256 全部一致，固件回传后哈希也一致。产物与本机构建清单在 `__AGENT/sessions/evidence/2026-11-17-b-mqtt/`；不上传含本机配置的固件或日志原件。

## 随机 bootId 与本轮验证（2026-11-18）

旧固件曾使用启动 Tick，出现过 `boot-b-12`、`boot-b-37`，它们可能跨重启重复。新实现位于 `common/identity/sproutsync_boot.c/.h`：启动时调用固定 SDK 的 `hi_cipher_trng_get_random_bytes()` 获取 16 字节，编码为 `boot-b-`（A 为 `boot-a-`）加 32 位十六进制随机串。128 位随机标识将碰撞概率降至实际可忽略的水平，不代表不同会话的时间先后。

已核对固定 SDK 启动顺序：`app_main.c` 的 `peripheral_init()` 初始化 Cipher，之后 `HOS_SystemInit()` 才运行 SproutSync 的应用初始化。本模块不重复初始化 Cipher，不使用 `rand()`、Tick 回退或 Flash/NV 计数器。生成失败、输出全零或缓冲区不足时清空输出并返回错误；主任务在 Wi-Fi/MQTT 之前停止，不发布无效会话。

bootId 只在本次应用启动生成一次，MQTT 断线重连保留 bootId 和递增序号。随机源的错误路径、边界长度和重连行为已通过主机替身测试；硬件连续复位现已取得下述真实证据，同次启动中的断线重连保持规则仍待真机专项验证。

新固件已在 SDK commit `275854412f9d3f1b8fae62aeef25b81095b449ac` 实际交叉编译：`BUILD SUCCESS`、退出码 0，allinone 大小 **817128 bytes**，SHA-256：

```text
3d5a847eb632a75a0878c24663926b4950f58c46a77d0ef121c3c5bc0841060c
```

公共应用的 13 个文件在 Windows/Ubuntu 逐项哈希一致，WinSCP 回传的 bin 哈希也一致。构建日志、`artifact-manifest.json` 和本轮 `hardware-verification.json` 位于本机被 Git 忽略的 `__AGENT/sessions/evidence/2026-11-18-b-trng/`。用户授权此次直接覆盖公共源码，未新增源码备份；Ubuntu 私有凭据未读取、未改动。bin 含本机配置，只供本机烧录，不公开上传。

真机验收步骤：

1. HiBurn 选择上述哈希的 allinone，烧录用 921600；完成后关闭烧录端口，串口用 115200。
2. 第一次复位，记录 `[BOOT] node=B bootId=boot-b-<32位十六进制>`、三项订阅 grant=0/1/1，以及 REAL `feedbackLux` 的发布。
3. 再次复位，确认随机串改变，seq 从本次启动的 0 开始递增。每次重启都产生新 bootId；同一次启动中的 MQTT 重连则保持原 bootId，不能重置 seq。
4. 后端收到新 boot 后先列为候选，历史照常保存。对照本次串口，由本机确认流程选择该会话；方法见 `backend/README.md` 的“开发板重启后，怎样确认新会话”。确认不把历史 state 当作新鲜安全状态。

2026-11-18 用户报告烧录上述产物，两次复位得到：

```text
第一次：boot-b-7e781783f43285e588944b1599388688
第二次：boot-b-c434c93d9c6baa9377c6b85dc8518e77
```

服务端分别保存 3 条（seq=0..2）和 17 条（seq=0..16）REAL 遥测，全部为非 retained、`quality.feedbackLux=ok`，重新执行契约校验通过。第二次的 SQLite 历史与 HTTP 光照查询一致；串口显示三项订阅 grant=0/1/1、约 10 秒发布周期。

随后网络中断，用户恢复网络并再次 RESET，得到 `boot-b-489d0b4ae47a5cd596bd28e779b98d68`。经用户明确核对串口、服务端核对 30 秒内新消息后，此会话在 seq=15 确认，审计编号为 2。HTTP 的活跃会话、`stale=false` 和 `sessionConflict=false` 已核对；独立进程重开数据库仍有确认记录，前两次启动历史完整保留。网络恢复后发生了 RESET，因此不能把这次操作算作“同次启动 MQTT 自动重连”验收。

本轮随机启动标识及本机人工会话切换已取得 REAL 证据。未回读芯片内完整固件哈希，两次随机串不同也不是随机源统计质量认证或绝对唯一性证明。自动可信重启确认、LWT 与执行器安全仍留待后续设计。

## B 接收 A/C 消息（2026-11-19 至 23，已完成 SDK 编译和 B 烧录，等待 A/C 接收验证）

本轮让 B 开始理解消息。接收流程为：`MQTT 回调 → 有界队列 → 工作任务解析 → 会话/序号/质量检查 → 本地观察状态`。A/C 队友不在场时，可以由电脑发送明确标记 SIM 的消息测试。当前不发布控制命令，不操作灯、水泵、GPIO 或 NV。

| 文件 | 具体职责 |
|---|---|
| `common/mqtt/` | 公共 MQTT 连接、重连、发布和回调入口；节点目录决定具体订阅行为 |
| `nodes/B/sproutsync_input_protocol.c/.h` | 使用真实 cJSON 检查字段、枚举、Topic 身份和 null 质量规则 |
| `nodes/B/sproutsync_input_state.c/.h` | 保存 A 光照、C 维护观察，处理重复、乱序、质量失效与超时 |
| `nodes/B/sproutsync_inputs.c/.h` | 管理队列、工作任务、断线和丢帧代次；输出有界摘要 |

队列最多 4 帧，每帧 JSON 最多 768 字节，Topic、bootId、eventCode 的本地上限为 63 字节。固定 SDK cJSON 数字 token 上限为 63 字节；超长数值表示会拒绝。重复 JSON 键、嵌入 NUL、非法 UTF-8、深层结构和尾随垃圾也拒绝。这些是接收实现边界，没有修改正式 Schema。

REAL/SIM 和 A/C 共四组观察，互不覆盖。A 的 `lux` 必须为数值且 `quality.lux=ok` 才显示有效；C 需要明确 `quality.imu=ok` 和非 UNKNOWN 的 `coverState`。较新的 null/invalid/UNKNOWN 会撤销旧有效值。无关字段不会延长光照或维护状态的有效时间。

当前窗口为 B 原始收包 tick 起 30 秒，只表示“近期观察过”，不是消息生成时间可信或设备安全。retained 不更新观察，重复不延长窗口；C 的 state/event 共享序号，cover 投影单独比较序号，迟到 CLOSED 不能覆盖较新 OPEN。网络断开或队列溢出后，旧代次帧不再提交，字段须超过失效时序号才恢复。

首次非 retained 合法消息只建立观察会话。随后陌生 bootId 或近期相同 seq 的不同原始字节会锁存冲突，旧会话后续消息不能自动解除。近期指纹缓存为每组 16 条，不是持久消息账本；同 seq 仅重排键或空白也按字节差异保守拒绝。B 本轮没有在线确认 A/C 会话的接口，出现候选冲突后，测试时重启 B 重新建立观察。后端的本机会话确认命令不会修改 B 的内存。

主机验证（使用本机已有 GCC 和固定 SDK 的 `third_party/cJSON` 源码目录）：

```powershell
& ./firmware/test/host/run.ps1 -Compiler '<gcc.exe 绝对路径>' -CjsonDirectory '<third_party/cJSON 绝对路径>'
npm run verify
```

C 解析器与 Ajv 使用共同样例对照；队列测试覆盖深拷贝、溢出、解析期间断线和启动失败，观察状态测试覆盖质量失效、跨 Topic 序号、积压、100/1000Hz 和 tick 回绕。仅运行未带 `-CjsonDirectory` 的主机命令会明确跳过真实 JSON 解析，不能声称全部通过。

电脑模拟发布者在项目根目录运行：

```powershell
node tools/sim-inputs.mjs
```

默认只校验并打印，不连接 Broker。需要实际发送时，在被 Git 忽略的 `tools/.env.sim.local` 中手工填写以下本机参数（不复用 SERVER 的 `backend/.env`）：

```text
SPROUTSYNC_SIM_MQTT_URL=mqtt://<Windows 热点 IP>:1883
SPROUTSYNC_SIM_A_USERNAME=A
SPROUTSYNC_SIM_A_PASSWORD=<A 的本机私有密码>
SPROUTSYNC_SIM_C_USERNAME=C
SPROUTSYNC_SIM_C_PASSWORD=<C 的本机私有密码>
```

先核对现有 Broker 的 A/C 认证与 B 的订阅权限，再显式发送：

```powershell
node --env-file=tools/.env.sim.local tools/sim-inputs.mjs --send
```

脚本固定发送 `SIM A lux=35 → SIM C OPEN → COVER_OPENED → CLOSED`，A 用 QoS0，C 用 QoS1，全部 retain=false，使用独立 client ID。每次模拟程序启动使用新 bootId，因此重复整轮测试前应重启 B；或者由后续专门测试工具保持同一模拟会话连续递增。模拟消息到达实体 B 也只能记为 SIM 接收通过。

新版烧录后的预期日志：`[MQTT][RX] queue=accepted`，随后出现 `[INPUT] topic=...`、`source=SIM node=A result=accepted` 与 `lux=35.00`；C 出现 OPEN、CLOSED 的观察摘要。所有输出都保持 `controlAllowed=0`，`observed=1` 只表示该代次提交时的观察快照。

本轮固定 SDK 构建结果：`BUILD SUCCESS`，SDK commit `275854412f9d3f1b8fae62aeef25b81095b449ac`，allinone 大小 **828360 bytes**，SHA-256：

```text
2762b502fbfcc81ea32e72f8fd15ba83ad903b3638239210d356c360b8aa5c10
```

文件已回传并覆盖本机 `C:\Users\leovo\OneDrive\Desktop\BearPi\Hi3861_wifiiot_app_allinone.bin`。源码 19 个公共文件在 Windows/Ubuntu 哈希一致。用户已烧录并确认 B 连接当前 Broker；下一步用 SIM 或真实 A/C 验证 B 的串口 `[INPUT]` 日志。

## C 节点首版的构建记录（2026-11-30）

首版将公共运行循环对 BH1750 的直接调用移入 A/B 节点接口，C 使用 E53_SC2 的 MPU6050。C 每约 10 秒发布真实采集路径的 `telemetry/C`（QoS 0）和 `state/C`（QoS 1），两类消息共用序号，均为 `retain=false`。I²C 故障或角度不可用时，遥测用 `null` 和 `quality.imu=invalid` 表示。

11 月 30 日的记录仅覆盖主机测试和 SDK 编译检查。12 月 7 日已分别烧录 B 和 C，验证 C 的真实 `state/C` 到达 B，以及 B/C 遥测经后端入库。当前构建仍上报 `coverState=UNKNOWN`，盖子标定、开合事件和执行保护待实机验证。 [应用目录与构建步骤](applications/SproutSync/README.md)
