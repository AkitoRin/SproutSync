<script>
export default {
	globalData: {
		appName: 'SproutSync'
	},
	onLaunch() {},
	onShow() {},
	onHide() {}
}
</script>

<style>
/* ============================================================
   SproutSync · 方案一「画廊暖白 × 深曜石黑 × 焦糖陶土」
   Editorial Botanical 设计系统：去薄荷绿模板化，克制留白、锐利排版、液态玻璃
   ============================================================ */
page {
	/* 画廊中性画布 */
	--bg-top: #f8f7f3;
	--bg-mid: #f4f2ec;
	--bg-bot: #eeece5;

	/* 主文字与深曜石主色调 */
	--ink: #171918;
	--ink-2: #434a46;
	--muted: #767e79;
	--faint: #a1a8a3;

	/* 克制高质感语义色（对标数据审计图表与植物生活志） */
	--pine: #256f4a;
	--pine-bright: #2f8b5d;
	--pine-deep: #1a5336;
	--pine-soft: #eaf4ee;

	--cobalt: #0a66d6;
	--cobalt-soft: #ebf3fe;
	--cobalt-deep: #084da3;

	--amber: #d97706;
	--amber-soft: #fef4e4;
	--amber-deep: #a35404;

	--clay: #c85a32;
	--clay-soft: #fceee8;
	--clay-deep: #9b3f1e;

	/* 兼容旧 token 映射 */
	--jade: var(--pine);
	--jade-bright: var(--pine-bright);
	--jade-deep: var(--pine-deep);
	--jade-soft: var(--pine-soft);
	--sky: var(--cobalt);
	--sky-soft: var(--cobalt-soft);
	--sky-deep: var(--cobalt-deep);
	--peach: var(--clay);
	--peach-soft: var(--clay-soft);
	--peach-deep: var(--clay-deep);

	/* 画廊纯白卡片与极细发丝描边 */
	--surface: #ffffff;
	--glass: rgba(255, 255, 255, 0.92);
	--glass-strong: rgba(255, 255, 255, 0.97);
	--glass-border: rgba(23, 25, 24, 0.065);
	--line: rgba(23, 25, 24, 0.075);
	--line-strong: rgba(23, 25, 24, 0.12);
	--line-jade: rgba(37, 111, 74, 0.22);

	/* 轻盈画廊阴影与圆角 */
	--shadow-card: 0 8rpx 26rpx rgba(22, 24, 22, 0.045), 0 1rpx 3rpx rgba(22, 24, 22, 0.03);
	--shadow-float: 0 22rpx 52rpx rgba(18, 22, 20, 0.13), 0 4rpx 12rpx rgba(18, 22, 20, 0.05);
	--shadow-obsidian: 0 14rpx 28rpx rgba(23, 25, 24, 0.22);
	--radius-xl: 36rpx;
	--radius-lg: 26rpx;
	--radius-md: 20rpx;
	--radius-pill: 999rpx;

	background-color: var(--bg-top);
	color: var(--ink);
	font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Helvetica Neue', sans-serif;
	font-size: 28rpx;
	line-height: 1.55;
	-webkit-font-smoothing: antialiased;
}

/* H5 端隐藏原生 tabBar、桌面滚动条，并保持旗舰纯白初始底色 */
/* #ifdef H5 */
page,
body {
	background-color: #ffffff;
}
.uni-tabbar-bottom,
uni-tabbar {
	display: none !important;
}
::-webkit-scrollbar {
	display: none;
	width: 0 !important;
	height: 0 !important;
}
/* #endif */

/* 画廊暖白纸感画布（彻底告别绿底大杂烩） */
.dewy-canvas {
	min-height: 100vh;
	background: linear-gradient(180deg, var(--bg-top) 0%, var(--bg-mid) 56%, var(--bg-bot) 100%);
	position: relative;
	overflow-x: hidden;
	box-sizing: border-box;
}

/* 极克制的晨光暖调微晕（烘托纸感，不抢主色） */
.ambient-orb {
	position: fixed;
	border-radius: 50%;
	pointer-events: none;
	z-index: 0;
	filter: blur(64rpx);
	opacity: 0.45;
}
.ambient-orb--jade {
	background: radial-gradient(circle, rgba(226, 208, 178, 0.45) 0%, rgba(226, 208, 178, 0) 70%);
}
.ambient-orb--sun {
	background: radial-gradient(circle, rgba(246, 210, 152, 0.42) 0%, rgba(246, 210, 152, 0) 70%);
}
.ambient-orb--sky {
	background: radial-gradient(circle, rgba(186, 208, 232, 0.34) 0%, rgba(186, 208, 232, 0) 70%);
}
.ambient-orb--peach {
	background: radial-gradient(circle, rgba(232, 176, 152, 0.32) 0%, rgba(232, 176, 152, 0) 70%);
}

/* 画廊纯白卡片 */
.glass-card,
.card {
	background: var(--glass);
	border: 1rpx solid var(--glass-border);
	border-radius: var(--radius-lg);
	box-shadow: var(--shadow-card);
}
.glass-card--strong {
	background: var(--glass-strong);
	backdrop-filter: blur(24px) saturate(160%);
	-webkit-backdrop-filter: blur(24px) saturate(160%);
}

/* 优雅等宽数字 */
.num-tabular {
	font-variant-numeric: tabular-nums;
	font-feature-settings: "tnum";
}
.mono {
	font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
	font-variant-numeric: tabular-nums;
}

.eyebrow {
	font-size: 20rpx;
	letter-spacing: 3rpx;
	text-transform: uppercase;
	color: var(--muted);
	font-weight: 600;
}

/* 通用触感按钮：深曜石黑主钮（克制高级） */
.btn {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 10rpx;
	width: 100%;
	box-sizing: border-box;
	padding: 26rpx 32rpx;
	border-radius: var(--radius-pill);
	font-size: 28rpx;
	font-weight: 600;
	border: none;
	transition: transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 160ms ease;
}
.btn::after {
	border: none;
}
.btn--primary {
	background: linear-gradient(145deg, #2b302d 0%, #171918 100%);
	color: #ffffff;
	box-shadow: var(--shadow-obsidian), inset 0 2rpx 1rpx rgba(255, 255, 255, 0.18);
}
.btn--ghost {
	background: #ffffff;
	color: var(--ink);
	border: 1rpx solid var(--line-strong);
}
.btn-press {
	transform: scale(0.96);
	opacity: 0.9;
}

/* 精致适中比例的自定义胶囊开关（替代微信偏大的原生 switch） */
.ios-switch {
	width: 78rpx;
	height: 44rpx;
	border-radius: 999rpx;
	padding: 4rpx;
	box-sizing: border-box;
	background: #e2e1db;
	display: flex;
	align-items: center;
	flex-shrink: 0;
	transition: background-color 220ms ease;
}
.ios-switch.is-on {
	background: #171918;
}
.ios-switch-thumb {
	width: 36rpx;
	height: 36rpx;
	border-radius: 50%;
	background: #ffffff;
	box-shadow: 0 2rpx 6rpx rgba(20, 22, 20, 0.16);
	transform: translateX(0);
	transition: transform 220ms cubic-bezier(0.34, 1.4, 0.64, 1);
}
.ios-switch.is-on .ios-switch-thumb {
	transform: translateX(34rpx);
}

/* 给悬浮液态玻璃底部栏留足安全空间 */
.tab-page-pad {
	padding-bottom: calc(196rpx + env(safe-area-inset-bottom));
}

@keyframes pulse-dot {
	0%, 100% { transform: scale(1); opacity: 1; }
	50% { transform: scale(1.45); opacity: 0.45; }
}

/* 动效降级支持（严禁在小程序 WXSS 中使用 * 通配选择器） */
.reduce-motion,
.reduce-motion .ambient-orb,
.reduce-motion .pill-dot,
.reduce-motion .sheen,
.reduce-motion .btn,
.reduce-motion .glass-card,
.reduce-motion .card {
	animation: none !important;
	transition: none !important;
}
</style>
