<script>
/**
 * 全局入口：只做注册，无任何网络 / 存储 / 登录逻辑
 * 纯前端 Demo，调试模式状态由 debug 页与 storage 本地保存。
 */
export default {
	globalData: {
		demoMode: true,
		debugEnabled: false
	},
	onLaunch: function () {
		// 预留：此处可做启动检查，当前 Demo 无网络与登录逻辑
	},
	onShow: function () {},
	onHide: function () {}
}
</script>

<style>
/* ================= 全局视觉 Token —— G「呼吸绿岛」风格 =================
   立体盆栽 + 流动渐变 + 漂浮光斑 + 玻璃拟态卡片 + 悦动动画
   颜色/圆角/阴影/间距统一在此定义，页面不写裸色值 */
page {
	/* 主色 */
	--mint: #57c98a;
	--mint-deep: #2e9e63;
	--mint-50: #eafaf0;
	--mint-100: #d9f2e4;
	--mint-200: #c7ecda;
	--leaf: #7fd39b;
	--leaf-deep: #3fa96b;
	--sun: #ffd97a;
	--water: #7ec8e8;
	--blush: #f4b9ad;

	/* 文字 */
	--ink: #2c4a38;
	--muted: #6d8a76;
	--faint: #a8b7ab;

	/* 面 */
	--glass: rgba(255, 255, 255, 0.72);
	--glass-strong: rgba(255, 255, 255, 0.86);
	--glass-line: rgba(255, 255, 255, 0.9);
	--line: rgba(87, 201, 138, 0.22);

	/* 阴影 / 圆角 / 间距 */
	--shadow: 0 16rpx 40rpx rgba(45, 110, 70, 0.16);
	--shadow-sm: 0 8rpx 20rpx rgba(45, 110, 70, 0.08);
	--radius: 36rpx;
	--radius-card: 28rpx;
	--sp-1: 8rpx;
	--sp-2: 16rpx;
	--sp-3: 24rpx;
	--sp-4: 32rpx;
	--sp-5: 48rpx;

	background: var(--mint-50);
	color: var(--ink);
	font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Helvetica Neue', sans-serif;
	font-size: 28rpx;
	line-height: 1.6;
}

/* 通用按钮类 */
.btn {
	display: block;
	width: 100%;
	text-align: center;
	padding: 26rpx;
	border-radius: 999rpx;
	font-size: 30rpx;
	font-weight: 500;
	border: none;
	transition: transform 150ms ease, opacity 150ms ease;
}
.btn--primary {
	background: linear-gradient(135deg, var(--mint), var(--mint-deep));
	color: #fff;
	box-shadow: 0 10rpx 24rpx rgba(46, 158, 99, 0.3);
}
.btn--ghost {
	background: var(--glass);
	color: var(--mint-deep);
	border: 1rpx solid var(--line);
}

.card {
	background: var(--glass);
	border: 1rpx solid var(--glass-line);
	border-radius: var(--radius-card);
	box-shadow: var(--shadow-sm);
}

.eyebrow {
	font-size: 20rpx;
	letter-spacing: 3rpx;
	color: var(--muted);
}

.mono {
	font-family: 'Courier New', ui-monospace, monospace;
	font-variant-numeric: tabular-nums;
}

/* 背景流动：渐变背景 + 缓慢动画（性能保守） */
.bg-flow {
	background: linear-gradient(135deg, var(--mint-50), var(--mint-100), var(--mint-200), var(--mint-50));
	background-size: 300% 300%;
	animation: bgflow 18s ease-in-out infinite;
}
@keyframes bgflow {
	0%, 100% { background-position: 0% 50%; }
	50% { background-position: 100% 50%; }
}

/* 漂浮光斑 */
.glow {
	position: absolute;
	border-radius: 50%;
	opacity: 0.45;
	pointer-events: none;
}
.glow--mint { background: rgba(140, 224, 176, 0.6); }
.glow--sun { background: rgba(255, 217, 122, 0.5); }
.glow--water { background: rgba(126, 200, 232, 0.45); }

/* 呼吸浮动 / 影子收缩 */
@keyframes petfloat {
	0%, 100% { transform: translateY(0); }
	50% { transform: translateY(-14rpx); }
}
@keyframes shadowb {
	0%, 100% { opacity: 0.2; }
	50% { opacity: 0.32; }
}
@keyframes pulse {
	0%, 100% { transform: scale(1); opacity: 1; }
	50% { transform: scale(1.04); opacity: 0.92; }
}

/* 动效降级：由调试页开关控制，给页面根节点加 reduce-motion 类
   注意：bg-flow 与 reduce-motion 是同一元素，必须用复合选择器（不能写后代） */
.bg-flow.reduce-motion,
.reduce-motion .glow,
.reduce-motion .btn,
.reduce-motion .card {
	animation: none !important;
	transition: none !important;
}
</style>
