<template>
	<view class="wb" :aria-label="'天气：' + label">
		<view v-if="loading" class="wb-spin"></view>
		<ui-icon v-else :name="iconName" :size="34" :color="iconColor" :stroke-width="2" />
		<text v-if="shortCity" class="wb-city">{{ shortCity }}</text>
		<text class="wb-temp num-tabular">{{ temp == null || temp === '--' ? '--' : temp + '°' }}</text>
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
		temp: { type: [Number, String], default: null },
		city: { type: String, default: '' },
		loading: { type: Boolean, default: false }
	},
	computed: {
		iconName() {
			return (ICON_MAP[this.type] || ICON_MAP.sunny).name
		},
		iconColor() {
			return (ICON_MAP[this.type] || ICON_MAP.sunny).color
		},
		shortCity() {
			const raw = String(this.city || '').trim()
			if (!raw || raw === '当前位置') return ''
			const clean = raw.replace(/^重庆市?[·•\s-]?/, '').replace(/[市区县]$/, '')
			return clean ? clean.slice(0, 4) : raw.slice(0, 4)
		}
	}
}
</script>

<style scoped>
.wb {
	display: inline-flex;
	align-items: center;
	gap: 6rpx;
	padding: 10rpx 14rpx;
	border-radius: 999rpx;
	background: rgba(255, 255, 255, 0.84);
	backdrop-filter: blur(16px);
	-webkit-backdrop-filter: blur(16px);
	border: 1rpx solid rgba(255, 255, 255, 0.94);
	box-shadow: 0 8rpx 20rpx rgba(21, 56, 37, 0.07);
}
.wb-spin {
	width: 26rpx;
	height: 26rpx;
	border-radius: 50%;
	border: 3rpx solid rgba(23, 25, 24, 0.14);
	border-top-color: var(--ink);
	box-sizing: border-box;
	animation: wb-rotate 750ms linear infinite;
}
@keyframes wb-rotate {
	0% { transform: rotate(0deg); }
	100% { transform: rotate(360deg); }
}
.wb-city {
	font-size: 21rpx;
	font-weight: 500;
	color: var(--muted);
}
.wb-temp {
	font-size: 24rpx;
	font-weight: 600;
	color: var(--ink-2);
}
</style>
