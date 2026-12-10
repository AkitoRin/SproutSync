<template>
	<view>
		<view
			class="water-btn"
			:class="{ disabled: !enabled, busy: busy }"
			role="button"
			:aria-label="ariaText"
			:hover-class="enabled && !busy ? 'water-hover' : ''"
			@click="onTap"
		>
			<text v-if="busy">浇水进行中…</text>
			<text v-else>💧 给小绿浇水</text>
		</view>
		<view v-if="!enabled && reason" class="reason">{{ reason }}</view>
	</view>
</template>

<script>
/** 浇水按钮：不可用时 toast 显示 reason；可用抛 water 事件 */
export default {
	name: 'water-button',
	props: {
		enabled: { type: Boolean, default: true },
		reason: { type: String, default: '' },
		busy: { type: Boolean, default: false }
	},
	computed: {
		ariaText() {
			if (this.busy) return '浇水进行中'
			return this.enabled ? '给小绿浇水' : this.reason
		}
	},
	methods: {
		onTap() {
			if (this.busy) return
			if (!this.enabled) {
				uni.showToast({
					title: this.reason || '现在不能浇水哦',
					icon: 'none',
					duration: 1800
				})
				return
			}
			this.$emit('water')
		}
	}
}
</script>

<style scoped>
.water-btn {
	width: 100%;
	/* 关键：width:100% 与 padding 同时存在时必须用 border-box，
	   否则实际宽度 = 容器 + 60rpx，会被父级 overflow:hidden 裁掉右边 */
	box-sizing: border-box;
	text-align: center;
	padding: 30rpx;
	border-radius: 999rpx;
	font-size: 32rpx;
	font-weight: 500;
	color: #fff;
	background: linear-gradient(135deg, var(--mint), var(--mint-deep));
	box-shadow: 0 10rpx 24rpx rgba(46, 158, 99, 0.3);
	transition: transform 150ms ease, opacity 150ms ease;
}
.water-hover { transform: scale(0.97); }
.water-btn.disabled { background: #d3d9d2; box-shadow: none; color: #fff; }
.water-btn.busy { background: var(--mint-deep); }
.reason {
	width: 100%;
	box-sizing: border-box;
	text-align: center;
	font-size: 22rpx;
	color: var(--muted);
	margin-top: 14rpx;
}
</style>
