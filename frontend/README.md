# SproutSync Frontend（uni-app 版）

本目录是 SproutSync 云养盆栽前端，按组长发布的 `feature/mud-frontend/frontend` 模板技术栈重写：**uni-app + Vue 3（选项式 API）**。

原微信原生小程序实现保留在 `../sproutsync-miniprogram/`，两者视觉与交互完全一致，仅实现语言不同。

## 运行方式（纯 npm，不依赖 HBuilderX）

本项目已从 HBuilderX 工程改造为 **uni-app CLI 工程**（Vue3 + Vite），只需 Node.js 与微信开发者工具。

> ⚠️ **本目录是仓库 npm workspaces 的成员**（根 `package.json` → `workspaces: ["contract","backend","frontend"]`）。
> 依赖统一由**仓库根目录**管理，`frontend/` 下**没有也不应该有独立的 `package-lock.json`**。

```bash
# 在仓库根目录执行（不是 frontend 目录）
cd SproutSync
npm install          # 一次安装所有 workspace 的依赖
```

### 开发调试（推荐）

```bash
# 方式一：根目录用 -w 指定 workspace（推荐）
npm run dev:mp-weixin -w @sproutsync/frontend

# 方式二：进到子目录执行（npm 会自动向上找 node_modules）
cd frontend && npm run dev:mp-weixin
```

- 产物输出到 `frontend/dist/dev/mp-weixin`，并持续监听源码改动自动重编译
- 微信开发者工具 → 导入项目 → 目录选择 **`frontend/dist/dev/mp-weixin`**
- 保持该命令窗口常驻；改完代码开发者工具会自动刷新

### 生产构建

```bash
npm run build:mp-weixin -w @sproutsync/frontend
```

- 产物输出到 `frontend/dist/build/mp-weixin`（已压缩，用于上传体验版/提审）
- 微信开发者工具导入该目录即可预览、真机调试、上传

### H5 预览（可选）

```bash
npm run dev:h5 -w @sproutsync/frontend
```

同一台电脑上的 SproutSync 后端运行在 `127.0.0.1:3000` 时：

- H5 预览与开发服务器已通过 [vite.config.js](vite.config.js) 自动代理 `/api/v1/*`（天气、AI 建议/对话、养护审计分析）和 `/api/*`（实时观测 `/health`、`/devices` 等）；
- 微信小程序在开发者工具中勾选「不校验合法域名」即可直连本机 `http://127.0.0.1:3000`（在 **我的 → 高级选项 → 设备状态与实验室** 中可切换「演示预览 / 实时连线」与后端地址）；
- 真实和风天气与大模型 API Key 统一配置在本机私有 `backend/.env`（复制自 `backend/.env.example`，**严禁提交进 Git**），未配置时前后端均会自动无感降级。

> ⚠️ **必须打开 `dist/**/mp-weixin` 目录，不能直接打开 `frontend` 根目录**。
> 微信开发者工具只认识小程序产物（`app.json` + `project.config.json`），`src/` 里的 `.vue` 是源码，工具无法解析。
>
> 产物里的 `project.config.json` 已自动带上 `manifest.json` → `mp-weixin.appid` 的 AppID。

## 协作说明（clone 后怎么跑）

### 别人拿到代码后

```bash
git clone <repo>
cd SproutSync
npm ci                                            # 按根 package-lock.json 还原所有 workspace 依赖
npm run dev:mp-weixin -w @sproutsync/frontend     # 构建用 build:mp-weixin -w 同上
```

### 必须提交 / 不要提交

| 提交 | 不要提交（已在 `.gitignore`） |
|---|---|
| `frontend/package.json` | `node_modules/` |
| `src/`（全部源码与静态资源） | `frontend/dist/`（编译产物） |
| `vite.config.js`、`index.html` | `unpackage/` |
| `README.md`、`.editorconfig` | `*.log` |
| **根目录 `package-lock.json`**（仓库统一维护） | `frontend/package-lock.json`（**禁止**，见下） |

⚠️ **`frontend/` 下不能有独立的 `package-lock.json`**。本项目是 npm workspaces，依赖树由**仓库根目录**的 lock 统一锁定；子目录放独立 lock 会让根 `npm ci` 校验失败（CI 报 `lock file out of sync`）。

⚠️ **改完 `frontend/package.json` 的依赖后，必须在根目录执行 `npm install` 并提交根 `package-lock.json`**，否则 CI 的 `npm ci` 会因 lock 不一致而失败。

### 环境要求

- **Node.js 24.22.3** —— 由根 `.nvmrc` 与根 `package.json` 的 `engines` 强制，且根 `.npmrc` 开启了 `engine-strict=true`
- npm ≥ 11.6.1
- 微信开发者工具（仅用于预览，编译不依赖它）

> 版本不一致时 `npm install` 会直接报 `EBADENGINE`。用 `nvm use`（自动读取根 `.nvmrc`）切到 24.22.3 再操作。

### AppID 说明

`src/manifest.json` 里的 `mp-weixin.appid` 属于项目方账号。他人编译**不受影响**，但真机预览、上传、提审需要该 AppID 的开发者权限；若用自己账号开发，改成自己的 AppID 即可。

## 目录结构

```
frontend/
├── package.json             # 依赖与 npm scripts（uni-app 3.0 Vue3 + vite 5.2.8）
├── vite.config.js           # Vite 配置（挂 @dcloudio/vite-plugin-uni）
├── index.html               # H5 入口，指向 /src/main.js
├── src/                     # ← 所有源码都在这里
│   ├── App.vue              # 全局入口 + 全局样式（原 app.js + app.wxss）
│   ├── main.js              # Vue3 createSSRApp 入口
│   ├── manifest.json        # 应用配置（含 mp-weixin appid）
│   ├── pages.json           # 页面路由 + tabBar（原 app.json）
│   ├── uni.scss             # SCSS 变量
│   ├── pages/
│   │   ├── index/index.vue      # 中央主页（沐芽）：盆栽舞台 + 2×2 环境卡片 + AI 今日建议 + 浇水/补光 + 天气定位抽屉
│   │   ├── detail/detail.vue    # 左侧 Tab（记录）：7/30 天可审计堆叠柱状图 + 多维趋势折线图 + 养护日记
│   │   ├── settings/settings.vue# 右侧 Tab（我的）：账号预览 + 植物档案改名 + 守护规则 + 偏好开关 + 实验室入口
│   │   ├── advisor/advisor.vue  # 子页：AI 园艺顾问（三维度诊断卡 + 快捷提问 + 多轮对话）
│   │   └── debug/debug.vue      # 子页（实验室）：演示/实机连线切换 + 三板实时读数 + 状态调试预设
│   ├── components/
│   │   ├── top-bar/         # 沉浸式顶部安全栏（适配胶囊按钮与状态栏高度）
│   │   ├── floating-dock/   # 悬浮雾面液态玻璃 3 栏底栏（中央水晶球未选灰态 / 选中翠绿摇晃）
│   │   ├── ui-icon/         # 统一矢量 SVG Data URI 图标库（H5 与小程序通用）
│   │   ├── audit-charts/    # 可审计 100 分评分柱状图与多系列 SVG 折线图
│   │   ├── plant-pet/       # 盆栽形象（三阶段 SVG + 轻拍/浇水/补光动画）
│   │   ├── status-pill/     # 状态与数据源胶囊
│   │   ├── water-button/    # 海洋蓝浇水主按钮
│   │   ├── weather-badge/   # 可点击定位/选城的天气角标
│   │   ├── diary-item/      # 日记条目
│   │   └── data-panel/      # 折叠原始数据
│   ├── utils/
│   │   ├── mock.js          # 本地演示数据源（字段名已对齐 02 契约）
│   │   ├── state.js         # 三维设备状态 + 情绪派生 + 浇水裁决 + UI 状态机
│   │   ├── advisor.js       # 本地规则园艺顾问（后端 AI 不可用或未配 Key 时降级兜底）
│   │   ├── profile.js       # 本地植物档案、账号预览与连接偏好持久化
│   │   ├── haptics.js       # 触感反馈封装（仅真机 iOS/Android 触发，自动排除开发者工具）
│   │   ├── format.js        # 展示层格式化
│   │   ├── motion.js        # 动效降级开关
│   │   └── weather.js       # 天气工具封装（优先走后端代理，失败回退示例）
│   ├── api/                 # 后端接入层
│   │   ├── contract.js      # 契约：信封解析、Topic、字段映射、命令/回执枚举
│   │   ├── client.js        # 网络：REST 快照 + WebSocket 实时 + 命令生命周期
│   │   ├── live.js          # 跨端 `uni.request` 实时观测查询（支持 H5 与微信小程序直连 A/B/C）
│   │   └── services.js      # 后端 `/api/v1/*` 业务接入（天气 + 模糊定位、AI 建议/对话、可审计分析）
│   └── static/              # 图片与 SVG（原 assets）
└── dist/                    # 编译产物（git 忽略）
    ├── dev/mp-weixin/       # ← 开发模式产物，微信开发者工具打开这个
    └── build/mp-weixin/     # ← 生产构建产物，上传用
```

## 接口契约对齐（《02 系统架构设计 v0.6》）

前端数据层严格按 02 文档第 3、4 章实现，**分层如下，不可混用**：

| 层 | 位置 | 职责 |
|---|---|---|
| 契约常量与解析 | `api/contract.js` | Topic、信封校验、字段映射、命令/回执枚举 |
| 网络接入 | `api/client.js` | REST 快照、实时通道、命令生命周期 |
| 设备状态派生 | `utils/state.js` 的 `deriveDeviceState` | B 三维状态 + C 舱盖状态 |
| 植物情绪 | `utils/state.js` 的 `derivePlantState` | P1 数字植物，**由设备状态派生，不替代它** |
| UI 交互态 | `utils/state.js` 的 `WATER_FSM` | 前端按钮流程，**不是**业务回执 |
| 业务回执 | `api/contract.js` 的 `ACK_STATUS` | B 的 accepted/rejected/running/completed/failed |

### 字段命名（与文档一致）

```js
sensor = {
  // A 遥测
  lux, soilRaw, soilMoisturePct, temperatureC, humidityPct,
  // B 状态
  feedbackLux, safetyMode, pumpMode, lightOn,
  // C 状态
  coverState, pitchDeg,
  // 质量对象（ok/stale/invalid/not_installed/calibrating）
  quality: { lux, soil, air, imu },
  // 元信息
  source, lastUpdatedAt
}
```

### 两条安全约定（务必守住）

1. **`coverState === 'UNKNOWN'` 一律按保守侧处理**：情绪降级为维护态、浇水按钮禁用（`REJECTED_UNKNOWN_COVER`）。文档明确「未知不能当成合盖」，代码里任何"缺失即默认 CLOSED"的写法都是错的。
2. **无 ack 不等于未执行**：命令超时只能标记 `timeout`/`unknown`，UI 措辞不得断言水泵没工作。

### 平台差异：SSE → WebSocket

02 文档 3.5 写的是「REST + SSE」，但**微信小程序没有 EventSource**，SSE 无法直接消费。因此 `api/client.js` 的实时通道改用 WebSocket：

```js
// 有 WS 时
createApiClient({ useMock: false, wsUrl: 'ws://<host>:3000/events' })

// 后端只提供 SSE 时，降级为轮询
createApiClient({ useMock: false, wsUrl: '', fallbackPolling: true, pollIntervalMs: 5000 })
```

### 当前接入状态

- 业务服务层 [src/api/services.js](src/api/services.js) 已对接后端四大 v1 接口：`GET /api/v1/weather`、`GET /api/v1/ai/advice`、`POST /api/v1/ai/chat`、`GET /api/v1/analytics`；
- 实机观测层 [src/api/live.js](src/api/live.js) 已通过 `uni.request` 兼容微信小程序与 H5，在 **我的 → 设备状态与实验室** 切换「实时连线」即可读取后端 A/B/C 实时遥测；
- 默认以「演示预览」模式启动，保证无后端或未填外部 Key 时也能完整体验全部界面与交互，同时诚实标注「演示 / 规则」来源，不把 `SIM` 混作 `REAL`。
- 定位权限：`src/manifest.json` 已声明 `getFuzzyLocation` 模糊定位；真机体验版/正式版需在微信公众平台后台开通 `wx.getFuzzyLocation` 接口权限并完成用户隐私保护指引审核（未开通时可直接使用抽屉内的手动城市切换）。

## 迁移映射（原生小程序 → uni-app）

| 原生小程序 | uni-app | 说明 |
|---|---|---|
| `app.js` | `App.vue` `<script>` | `globalData` 挂在组件 options 上 |
| `app.json` | `pages.json` + `manifest.json` | 页面路由、tabBar、窗口样式 |
| `app.wxss` | `App.vue` `<style>` | 全局 CSS 变量与通用类 |
| `pages/x/x.wxml` | `pages/x/x.vue` `<template>` | `wx:if`→`v-if`、`wx:for`→`v-for` |
| `pages/x/x.wxss` | `pages/x/x.vue` `<style scoped>` | rpx 单位保持不变 |
| `pages/x/x.js` | `pages/x/x.vue` `<script>` | `Page({})`→`export default` |
| `components/x/` | `components/x/x.vue` | `Component({})`→ Vue 组件 options |
| `properties` + `observers` | `props` + `computed` | 派生值优先用 computed |
| `triggerEvent('x')` | `$emit('x')` | 事件名保持一致 |
| `bindtap` / `bind:xx` | `@click` / `@xx` | `catchtap`→`@click.stop` |
| `wx.*` | `uni.*` | 存储、Toast、Modal、switchTab |
| `assets/` | `static/` | 引用路径 `/assets/`→`/static/` |
| `utils/*.js`（CommonJS） | `utils/*.js`（ESM） | `module.exports`→`export` |

**关键差异说明：**

1. **数据更新**：`this.setData({a, b})` → 直接赋值 `this.a = ...; this.b = ...`（Vue 响应式）。
2. **`setData` 回调**：`this.setData(data, cb)` → 赋值后 `this.$nextTick(cb)`。
3. **页面生命周期**：`onLoad/onShow/onUnload` 在 uni-app 中可直接写在组件 options 里，行为一致。
4. **样式隔离**：原生组件的样式天然隔离，uni-app 用 `<style scoped>` 达到同样效果；全局 CSS 变量定义在 `page` 选择器上，可正常穿透继承。

## 设计约束（未改变）

- 角色**没有独立头部**，茎干本身就是脸和身体；五官直接画在茎干正面。
- 三阶段：幼苗 2 叶、成长 5 叶、茂盛 7 叶；成长靠茎高与叶数体现。
- 视觉 token 统一在 `App.vue` 的 `page {}` 里定义，组件只引用 CSS 变量。
- 动效克制：呼吸为 `scaleY(1.012)` 级微动；点击为整株压扁反馈，不改动表情。

## 待办

- 真机验证 SVG 图片在小程序端的加载（部分机型 WebView 对本地 SVG 支持有差异，必要时转 base64）。
- 接入真实后端时，替换 `utils/mock.js` 与 `utils/weather.js` 内部实现，页面无需改动。
