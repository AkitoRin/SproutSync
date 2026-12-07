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

同一台电脑上的 SproutSync 后端运行在 `127.0.0.1:3000` 时，打开 H5 页面并进入 **调试 → 实机联调**。面板通过开发服务器的代理读取后端的 MQTT 状态、B 的反馈光照、C 的姿态和盖状态。点击「刷新实机数据」可查看新的接收序号与时间。首页和调试页的演示预设使用原有的模拟数据。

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
│   │   ├── index/index.vue      # 首页：盆栽 + 浇水状态机 + 天气
│   │   ├── detail/detail.vue    # 成长日记 + 心情曲线 + 原始数据
│   │   ├── settings/settings.vue# 照料贴士（只读）
│   │   └── debug/debug.vue      # 调试台：5 态 / 阶段 / 天气 / 倾倒
│   ├── components/
│   │   ├── plant-pet/       # 盆栽形象（三阶段 SVG + 动画）
│   │   ├── status-pill/     # 状态标签
│   │   ├── water-button/    # 浇水按钮
│   │   ├── weather-badge/   # 天气角标
│   │   ├── diary-item/      # 日记条目
│   │   └── data-panel/      # 折叠原始数据
│   ├── utils/
│   │   ├── mock.js          # 本地 mock 数据源（字段名已对齐 02 契约）
│   │   ├── state.js         # 三维设备状态 + 情绪派生 + 浇水裁决 + UI 状态机
│   │   ├── format.js        # 展示层格式化
│   │   ├── motion.js        # 动效降级开关
│   │   └── weather.js       # 天气接口层（当前 mock）
│   ├── api/                 # 后端接入层
│   │   ├── contract.js      # 契约：信封解析、Topic、字段映射、命令/回执枚举
│   │   └── client.js        # 网络：REST 快照 + WebSocket 实时 + 命令生命周期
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

`DEFAULT_CONFIG.useMock = true` —— 不发起任何网络请求，直接读本地 mock，页面照常运行。接后端时只需：

```js
createApiClient({
  useMock: false,
  baseUrl: 'http://<后端地址>:3000',
  wsUrl: 'ws://<后端地址>:3000/events'
})
```

页面代码无需改动。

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
