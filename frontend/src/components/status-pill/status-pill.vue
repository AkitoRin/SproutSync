<template>
	<view class="pill">
		<text class="pill-icon">{{ icon }}</text>
		<text class="pill-label">{{ state.label }}</text>
		<text v-if="quality" class="pill-quality">{{ quality }}</text>
	</view>
</template>

<script>
/** 状态标签：状态对象 + 质量标记，图标随状态变（不只靠颜色） */
const ICONS = { happy: '☀', thirsty: '💧', lowLight: '◐', sleeping: '☾', maint: '✳' }

export default {
	name: 'status-pill',
	props: {
		state: {
			type: Object,
			default: () => ({ key: 'happy', label: '开心' })
		},
		quality: { type: String, default: '演示数据' }
	},
	computed: {
		icon() {
			return ICONS[this.state && this.state.key] || '☀'
		}
	}
}
</script>

<style scoped>
.pill {
	display: inline-flex;
	align-items: center;
	gap: 12rpx;
	background: var(--glass-strong);
	border: 1rpx solid var(--glass-line);
	border-radius: 999rpx;
	padding: 10rpx 22rpx;
	box-shadow: var(--shadow-sm);
}
.pill-icon { font-size: 28rpx; }
.pill-label { font-size: 26rpx; color: var(--ink); }
.pill-quality {
	font-size: 18rpx;
	color: #b5852e;
	background: rgba(255, 217, 122, 0.32);
	padding: 2rpx 12rpx;
	border-radius: 999rpx;
}
</style>
