<template>
	<view class="wb" :aria-label="'天气：' + label">
		<ui-icon :name="iconName" :size="36" :color="iconColor" :stroke-width="2" />
		<text v-if="temp != null" class="wb-temp num-tabular">{{ temp }}°</text>
	</view>
</template>

<script>
import UiIcon from '@/components/ui-icon/ui-icon.vue'

const ICON_MAP = {
	sunny: { name: 'sun', color: '#e29632' },
	cloudy: { name: 'cloud', color: '#6b8594' },
	rainy: { name: 'rain', color: '#3498d8' },
	night: { name: 'moon', color: '#6b75a8' }
}

export default {
	name: 'weather-badge',
	components: { UiIcon },
	props: {
		type: { type: String, default: 'sunny' },
		label: { type: String, default: '晴' },
		temp: { type: [Number, String], default: null }
	},
	computed: {
		iconName() {
			return (ICON_MAP[this.type] || ICON_MAP.sunny).name
		},
		iconColor() {
			return (ICON_MAP[this.type] || ICON_MAP.sunny).color
		}
	}
}
</script>

<style scoped>
.wb {
	display: inline-flex;
	align-items: center;
	gap: 8rpx;
	padding: 12rpx 18rpx;
	border-radius: 999rpx;
	background: rgba(255, 255, 255, 0.84);
	backdrop-filter: blur(16px);
	-webkit-backdrop-filter: blur(16px);
	border: 1rpx solid rgba(255, 255, 255, 0.94);
	box-shadow: 0 8rpx 20rpx rgba(21, 56, 37, 0.07);
}
.wb-temp {
	font-size: 24rpx;
	font-weight: 600;
	color: var(--ink-2);
}
</style>
