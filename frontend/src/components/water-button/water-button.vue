<template>
	<view class="wb-wrap">
		<view
			class="water-btn"
			:class="{ disabled: !enabled, busy: busy }"
			role="button"
			:aria-label="ariaText"
			:hover-class="enabled && !busy ? 'water-hover' : ''"
			@click="onTap"
		>
			<view v-if="enabled && !busy" class="sheen"></view>
			<ui-icon
				:name="busy ? 'refresh' : (enabled ? 'drop-solid' : 'lock')"
				:size="32"
				:color="enabled || busy ? '#ffffff' : '#767e79'"
				:stroke-width="2.1"
			/>
			<text class="water-text">{{ labelText }}</text>
		</view>
	</view>
</template>

<script>
import UiIcon from '@/components/ui-icon/ui-icon.vue'
import * as haptics from '@/utils/haptics.js'

export default {
	name: 'water-button',
	components: { UiIcon },
	props: {
		enabled: { type: Boolean, default: true },
		reason: { type: String, default: '' },
		busy: { type: Boolean, default: false },
		busyText: { type: String, default: '正在浇水…' },
		plantName: { type: String, default: '沐芽' }
	},
	computed: {
		labelText() {
			if (this.busy) return this.busyText
			if (!this.enabled) return '暂不可浇水'
			return `给${this.plantName}浇水`
		},
		ariaText() {
			if (this.busy) return this.busyText
			return this.enabled ? `给${this.plantName}浇水` : this.reason
		}
	},
	methods: {
		onTap() {
			if (this.busy) return
			if (!this.enabled) {
				haptics.tapLight()
				uni.showToast({
					title: this.reason || '现在不能浇水哦',
					icon: 'none',
					duration: 2000
				})
				return
			}
			haptics.tapMedium()
			this.$emit('water')
		}
	}
}
</script>

<style scoped>
.wb-wrap { width: 100%; }
.water-btn {
	position: relative;
	overflow: hidden;
	width: 100%;
	box-sizing: border-box;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 12rpx;
	height: 98rpx;
	padding: 0 28rpx;
	border-radius: 999rpx;
	color: #ffffff;
	background: linear-gradient(135deg, #2794ff 0%, #007aff 58%, #0062d6 100%);
	box-shadow:
		0 14rpx 28rpx rgba(0, 122, 255, 0.3),
		inset 0 2rpx 1rpx rgba(255, 255, 255, 0.34);
	transition: transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 160ms ease;
}
.water-text {
	font-size: 30rpx;
	font-weight: 600;
	letter-spacing: 1rpx;
}
.sheen {
	position: absolute;
	top: 0;
	left: -60%;
	width: 45%;
	height: 100%;
	background: linear-gradient(110deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.16) 50%, rgba(255, 255, 255, 0) 100%);
	animation: btn-sheen 4.6s ease-in-out infinite;
	pointer-events: none;
}
@keyframes btn-sheen {
	0%, 68% { left: -60%; }
	100% { left: 130%; }
}
.water-hover { transform: scale(0.96); }
.water-btn.disabled {
	background: #e9e7e0;
	border: 1rpx solid rgba(23, 25, 24, 0.08);
	box-shadow: none;
	color: var(--muted);
}
.water-btn.busy {
	background: linear-gradient(135deg, #1b78e4 0%, #0a66d6 100%);
	box-shadow: 0 12rpx 24rpx rgba(10, 102, 214, 0.28);
}
</style>
