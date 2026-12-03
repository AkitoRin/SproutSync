<template>
	<view class="page bg-flow" :class="{ 'reduce-motion': reduceMotion }">
		<view class="glow glow-sun g1"></view>

		<view class="notice card">
			<view class="notice-icon">🔒</view>
			<view class="notice-text">
				照料规则由舱体自己守护，手机这边只看看就好——这样小绿永远安全。
			</view>
		</view>

		<view class="section-title">照料小贴士</view>
		<view v-for="row in rows" :key="row.key" class="row card">
			<view class="row-label">{{ row.label }}</view>
			<view class="row-right">
				<text class="row-value mono">{{ row.value }}</text>
				<text class="readonly">只读 · 待接入</text>
			</view>
		</view>

		<view class="footer">SproutSync · 云养盆栽 Demo</view>
	</view>
</template>

<script>
/** 设置页：只读展示，前端不可上调阈值 */
import * as motion from '@/utils/motion.js'

const THRESHOLDS = [
	{ key: 'luxMin', label: '光照下限', value: '2000 lx' },
	{ key: 'soilDry', label: '土壤干燥阈值', value: '30 %' },
	{ key: 'waterMs', label: '浇水时长', value: '3000 ms' },
	{ key: 'cooldownMs', label: '冷却期', value: '60000 ms' }
]

export default {
	name: 'settings-page',
	data() {
		return { rows: THRESHOLDS, reduceMotion: false }
	},
	onShow() {
		motion.sync(this)
	}
}
</script>

<style scoped>
.page {
	min-height: 100vh;
	padding: 36rpx 32rpx 80rpx;
	box-sizing: border-box;
	position: relative;
	overflow: hidden;
}
.g1 {
	position: absolute;
	width: 300rpx;
	height: 300rpx;
	top: -80rpx;
	right: -100rpx;
	border-radius: 50%;
}
.notice {
	display: flex;
	align-items: center;
	gap: 20rpx;
	padding: 32rpx;
	position: relative;
	z-index: 2;
}
.notice-icon { font-size: 48rpx; flex-shrink: 0; }
.notice-text { font-size: 26rpx; color: var(--ink); line-height: 1.7; }
.section-title {
	font-size: 26rpx;
	color: var(--muted);
	margin: 40rpx 0 18rpx 6rpx;
	letter-spacing: 2rpx;
	position: relative;
	z-index: 2;
}
.row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 28rpx;
	margin-bottom: 16rpx;
	position: relative;
	z-index: 2;
}
.row-label { font-size: 28rpx; color: var(--ink); }
.row-right { display: flex; align-items: center; gap: 16rpx; }
.row-value { font-size: 26rpx; color: var(--mint-deep); }
.readonly {
	font-size: 18rpx;
	color: var(--muted);
	background: rgba(143, 163, 152, .15);
	padding: 4rpx 12rpx;
	border-radius: 999rpx;
}
.footer { text-align: center; font-size: 20rpx; color: var(--faint); margin-top: 60rpx; }
</style>
