<template>
	<view class="pill" :class="'pill--' + tone">
		<view class="pill-dot"></view>
		<text class="pill-label">{{ state.shortLabel || state.label || '舒畅' }}</text>
		<text v-if="sourceLabel" class="pill-source" :class="{ 'pill-source--real': isReal }">{{ sourceLabel }}</text>
	</view>
</template>

<script>
export default {
	name: 'status-pill',
	props: {
		state: {
			type: Object,
			default: () => ({ key: 'happy', label: '心情舒畅', shortLabel: '舒畅' })
		},
		isReal: { type: Boolean, default: false },
		sourceLabel: { type: String, default: '演示' }
	},
	computed: {
		tone() {
			const k = this.state && this.state.key
			if (k === 'thirsty') return 'sky'
			if (k === 'lowLight') return 'amber'
			if (k === 'maint') return 'peach'
			if (k === 'sleeping') return 'muted'
			return 'jade'
		}
	}
}
</script>

<style scoped>
.pill {
	display: inline-flex;
	align-items: center;
	gap: 10rpx;
	background: rgba(255, 255, 255, 0.84);
	backdrop-filter: blur(18px);
	-webkit-backdrop-filter: blur(18px);
	border: 1rpx solid rgba(255, 255, 255, 0.94);
	border-radius: 999rpx;
	padding: 10rpx 18rpx;
	box-shadow: 0 8rpx 20rpx rgba(21, 56, 37, 0.07);
}
.pill-dot {
	width: 14rpx;
	height: 14rpx;
	border-radius: 50%;
	background: var(--jade);
	animation: pulse-dot 2.6s ease-in-out infinite;
}
.pill--sky .pill-dot { background: var(--sky); }
.pill--amber .pill-dot { background: var(--amber); }
.pill--peach .pill-dot { background: var(--peach); }
.pill--muted .pill-dot { background: var(--faint); animation: none; }

.pill-label {
	font-size: 24rpx;
	font-weight: 600;
	color: var(--ink);
}
.pill-source {
	font-size: 18rpx;
	font-weight: 600;
	color: var(--amber-deep);
	background: var(--amber-soft);
	padding: 2rpx 12rpx;
	border-radius: 999rpx;
}
.pill-source--real {
	color: var(--jade-deep);
	background: var(--jade-soft);
}
</style>
