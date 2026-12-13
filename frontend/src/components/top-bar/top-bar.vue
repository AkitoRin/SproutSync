<template>
	<view class="top-bar" :style="wrapStyle">
		<view class="top-bar-inner" :style="innerStyle">
			<slot />
		</view>
	</view>
</template>

<script>
import { getNavMetrics } from '@/utils/profile.js'

export default {
	name: 'top-bar',
	data() {
		return {
			metrics: { statusBarHeight: 20, navHeight: 44, rightSafePx: 16 }
		}
	},
	created() {
		this.metrics = getNavMetrics()
	},
	computed: {
		wrapStyle() {
			const topPad = Math.max(this.metrics.statusBarHeight || 0, 14)
			return {
				paddingTop: topPad + 'px'
			}
		},
		innerStyle() {
			return {
				minHeight: this.metrics.navHeight + 'px',
				paddingRight: this.metrics.rightSafePx + 'px'
			}
		}
	}
}
</script>

<style scoped>
.top-bar {
	position: relative;
	z-index: 20;
	width: 100%;
	box-sizing: border-box;
}
.top-bar-inner {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding-left: 32rpx;
	box-sizing: border-box;
}
</style>
