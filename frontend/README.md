# SproutSync Frontend（uni-app 版）

本目录是 SproutSync 云养盆栽前端，按组长发布的 `feature/mud-frontend/frontend` 模板技术栈重写：**uni-app + Vue 3（选项式 API）**。

原微信原生小程序实现保留在 `../sproutsync-miniprogram/`，两者视觉与交互完全一致，仅实现语言不同。

## 运行方式（纯 npm，不依赖 HBuilderX）

本项目已从 HBuilderX 工程改造为 **uni-app CLI 工程**（Vue3 + Vite），只需 Node.js 与微信开发者工具。

```bash
cd frontend
npm install          # 首次执行，安装 uni-app 依赖（约 532 个包）
```

### 开发调试（推荐）

```bash
npm run dev:mp-weixin
```

- 产物输出到 `dist/dev/mp-weixin`，并持续监听源码改动自动重编译
- 微信开发者工具 → 导入项目 → 目录选择 **`frontend/dist/dev/mp-weixin`**
- 保持该命令窗口常驻；改完代码开发者工具会自动刷新

### 生产构建

```bash
npm run build:mp-weixin
```

- 产物输出到 `dist/build/mp-weixin`（已压缩，用于上传体验版/提审）
- 微信开发者工具导入该目录即可预览、真机调试、上传

### H5 预览（可选）

```bash
npm run dev:h5       # 浏览器打开，便于快速看样式
```

> ⚠️ **必须打开 `dist/**/mp-weixin` 目录，不能直接打开 `frontend` 根目录**。
> 微信开发者工具只认识小程序产物（`app.json` + `project.config.json`），`src/` 里的 `.vue` 是源码，工具无法解析。
>
> 产物里的 `project.config.json` 已自动带上 `manifest.json` → `mp-weixin.appid` 的 AppID。

## 协作说明（clone 后怎么跑）

### 别人拿到代码后

```bash
git clone <repo>
cd frontend
npm ci                # 按 package-lock.json 精确还原依赖（比 npm install 更快更稳）
npm run dev:mp-weixin # 或 npm run build:mp-weixin
```

> 已实测：从干净副本执行 `npm ci` → `npm run build:mp-weixin` 可成功编译，产物（68 个文件）与作者本机完全一致。

### 必须提交 / 不要提交

| 提交 | 不提交（已在 `.gitignore`） |
|---|---|
| `package.json`、`package-lock.json` | `node_modules/` |
| `src/`（全部源码与静态资源） | `dist/`（编译产物） |
| `vite.config.js`、`index.html` | `unpackage/` |
| `README.md`、`.editorconfig`、`.nvmrc` | `*.log` |

⚠️ **`package-lock.json` 必须提交**。uni-app 的依赖是 `3.0.0-alpha-*` 形式，没有 lock 文件时不同时间安装可能解析到不同版本，导致「我这儿能编译、你那儿报错」。

### 环境要求

- **Node.js ≥ 18**（`.nvmrc` 标注 22，为实际验证版本；vite 5 最低要求 18）
- npm ≥ 8
- 微信开发者工具（仅用于预览，编译不依赖它）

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
│   │   ├── mock.js          # 单一数据源（接后端只改这里）
│   │   ├── state.js         # 状态派生 + 浇水状态机 + 成长阶段
│   │   ├── format.js        # 展示层格式化
│   │   ├── motion.js        # 动效降级开关
│   │   └── weather.js       # 天气接口层（当前 mock）
│   └── static/              # 图片与 SVG（原 assets）
└── dist/                    # 编译产物（git 忽略）
    ├── dev/mp-weixin/       # ← 开发模式产物，微信开发者工具打开这个
    └── build/mp-weixin/     # ← 生产构建产物，上传用
```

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
