<template>
	<view class="wb" :aria-label="'天气：' + label">
		<image class="wb-img" :src="iconSrc" mode="aspectFit" />
	</view>
</template>

<script>
/**
 * 天气角标：白色正圆 + 居中 SVG 图标
 * 用 SVG 而非 CSS 细线绘制——CSS 细线旋转后抗锯齿会变淡甚至消失（八道光芒残缺），
 * SVG 的 stroke 是几何宽度，任意角度都精确。
 */
const ICON_SRC = {
	sunny: '/static/weather/sunny.svg',
	cloudy: '/static/weather/cloudy.svg',
	rainy: '/static/weather/rainy.svg',
	night: '/static/weather/night.svg'
}

export default {
	name: 'weather-badge',
	props: {
		type: { type: String, default: 'sunny' },
		label: { type: String, default: '晴' }
	},
	computed: {
		iconSrc() {
			return ICON_SRC[this.type] || ICON_SRC.sunny
		}
	}
}
</script>

<style scoped>
/* 天气角标：白色正圆 + 居中 SVG 图标 */
.wb {
	width: 76rpx;
	height: 76rpx;
	border-radius: 50%;
	background: var(--glass-strong);
	border: 1rpx solid var(--glass-line);
	box-shadow: var(--shadow-sm);
	display: flex;
	align-items: center;
	justify-content: center;
}
.wb-img {
	width: 48rpx;
	height: 48rpx;
}
</style>
