<template>
	<view class="page bg-flow" :class="{ 'reduce-motion': reduceMotion }">
		<view class="glow glow-mint g1"></view>
		<view class="glow glow-water g2"></view>

		<!-- 顶部 -->
		<view class="header">
			<view class="eyebrow">GROWTH DIARY</view>
			<view class="title">小绿的成长日记</view>
			<view class="sub">它把每一天都记下来了</view>
		</view>

		<!-- 心情曲线 -->
		<view class="section-title">最近的心情</view>
		<view class="chart card">
			<view v-for="item in mood" :key="item.date" class="chart-col">
				<view v-if="item.tag" class="chart-tag">{{ item.tag }}</view>
				<view class="chart-bar" :style="{ height: item.score + '%' }"></view>
				<view class="chart-date">{{ item.date }}</view>
			</view>
		</view>

		<!-- 日记 -->
		<view class="section-title">日记</view>
		<diary-item v-for="item in diary" :key="item.id" :item="item" />

		<!-- 折叠原始数据 -->
		<data-panel :raw="raw" />
	</view>
</template>

<script>
/** 详情页：成长日记 + 心情曲线 + 折叠原始数据，只读 */
import * as mock from '@/utils/mock.js'
import * as motion from '@/utils/motion.js'
import DiaryItem from '@/components/diary-item/diary-item.vue'
import DataPanel from '@/components/data-panel/data-panel.vue'

export default {
	name: 'detail-page',
	components: { DiaryItem, DataPanel },
	data() {
		return {
			diary: mock.DIARY,
			mood: mock.MOOD_SERIES,
			raw: mock.RAW_DATA,
			quality: '演示数据',
			reduceMotion: false
		}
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
.glow { position: absolute; border-radius: 50%; pointer-events: none; }
.g1 { width: 300rpx; height: 300rpx; top: -80rpx; left: -80rpx; }
.g2 { width: 300rpx; height: 300rpx; bottom: 160rpx; right: -100rpx; }
.header { position: relative; z-index: 2; }
.title { font-size: 40rpx; font-weight: 600; margin-top: 12rpx; }
.sub { font-size: 24rpx; color: var(--muted); margin-top: 6rpx; }
.section-title {
	font-size: 26rpx;
	color: var(--muted);
	margin: 36rpx 0 18rpx 6rpx;
	letter-spacing: 2rpx;
	position: relative;
	z-index: 2;
}

.chart {
	display: flex;
	align-items: flex-end;
	gap: 10rpx;
	height: 300rpx;
	padding: 24rpx 16rpx 16rpx;
	position: relative;
	z-index: 2;
}
.chart-col {
	flex: 1;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: flex-end;
	height: 100%;
	min-width: 0;
}
.chart-tag {
	font-size: 16rpx;
	color: var(--mint-deep);
	margin-bottom: 4rpx;
	white-space: nowrap;
}
.chart-bar {
	width: 70%;
	border-radius: 10rpx 10rpx 0 0;
	background: linear-gradient(180deg, var(--leaf), var(--mint-deep));
}
.chart-date { font-size: 16rpx; color: var(--faint); margin-top: 8rpx; }

.diary-item, .data-panel { position: relative; z-index: 2; }
</style>
