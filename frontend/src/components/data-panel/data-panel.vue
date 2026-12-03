<template>
	<view class="panel card">
		<view
			class="panel-head"
			:aria-label="expanded ? '收起原始数据' : '展开原始数据'"
			@click="toggle"
		>
			<text>{{ expanded ? '▾' : '▸' }} 查看原始数据</text>
			<text class="panel-tag">演示数据</text>
		</view>
		<view v-if="expanded" class="panel-body">
			<view class="panel-note">以下为原始数值，质量见标签</view>
			<view v-for="row in raw" :key="row.label" class="panel-row">
				<text class="row-label">{{ row.label }}</text>
				<text class="row-value mono">{{ row.value }}</text>
				<text class="row-q" :class="'q-' + row.quality">{{ row.quality }}</text>
			</view>
		</view>
	</view>
</template>

<script>
/** 折叠原始数据面板：默认折叠，顶部固定诚实提示 */
export default {
	name: 'data-panel',
	props: {
		raw: { type: Array, default: () => [] }
	},
	data() {
		return { expanded: false }
	},
	methods: {
		toggle() {
			this.expanded = !this.expanded
		}
	}
}
</script>

<style scoped>
.panel { padding: 28rpx; margin-top: 32rpx; }
.panel-head {
	display: flex;
	justify-content: space-between;
	align-items: center;
	font-size: 26rpx;
	color: var(--mint-deep);
}
.panel-tag { font-size: 20rpx; color: var(--muted); }
.panel-body { margin-top: 20rpx; border-top: 1rpx solid var(--line); padding-top: 16rpx; }
.panel-note { font-size: 20rpx; color: var(--faint); margin-bottom: 12rpx; }
.panel-row {
	display: flex;
	align-items: center;
	gap: 12rpx;
	padding: 14rpx 0;
	border-bottom: 1rpx solid var(--line);
}
.panel-row:last-child { border-bottom: none; }
.row-label { font-size: 24rpx; color: var(--muted); flex: 1; }
.row-value { font-size: 24rpx; color: var(--ink); }
.row-q { font-size: 18rpx; padding: 2rpx 10rpx; border-radius: 999rpx; flex-shrink: 0; }
.q-ok { color: var(--mint-deep); background: var(--mint-50); }
.q-not_installed { color: #b5852e; background: rgba(255, 217, 122, 0.3); }
.q-stale, .q-invalid, .q-calibrating { color: var(--muted); background: rgba(143, 163, 152, 0.15); }
</style>
