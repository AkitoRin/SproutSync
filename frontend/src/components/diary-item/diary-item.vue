<template>
	<view class="diary-item card">
		<view class="diary-icon">{{ icon }}</view>
		<view class="diary-body">
			<view class="diary-text">{{ item.text }}</view>
			<view class="diary-date mono">{{ item.date }}</view>
		</view>
	</view>
</template>

<script>
/** 日记条目：左图标（按 mood）+ 右文案 + 弱化日期 */
const ICONS = { happy: '☀', thirsty: '💧', lowLight: '◐', sleeping: '☾', maint: '✳' }

export default {
	name: 'diary-item',
	props: {
		item: { type: Object, default: () => ({}) }
	},
	computed: {
		icon() {
			return ICONS[this.item && this.item.mood] || '☀'
		}
	}
}
</script>

<style scoped>
.diary-item {
	display: flex;
	align-items: center;
	gap: 20rpx;
	padding: 24rpx;
	margin-bottom: 16rpx;
}
.diary-icon {
	width: 72rpx;
	height: 72rpx;
	border-radius: 22rpx;
	background: linear-gradient(135deg, var(--mint-50), var(--mint-200));
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: 34rpx;
	flex-shrink: 0;
}
.diary-body { flex: 1; min-width: 0; }
.diary-text { font-size: 26rpx; color: var(--ink); }
.diary-date { font-size: 20rpx; color: var(--faint); margin-top: 6rpx; }
</style>
