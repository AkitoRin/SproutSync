<template>
	<view class="panel glass-card">
		<view
			class="panel-head"
			:aria-label="expanded ? '收起环境读数详情' : '展开环境读数详情'"
			@click="toggle"
		>
			<view class="panel-title-wrap">
				<ui-icon name="sliders" :size="28" color="#171918" />
				<text class="panel-title">详细环境读数</text>
			</view>
			<view class="panel-right">
				<text class="panel-tag" :class="{ 'panel-tag--real': isReal }">{{ sourceText }}</text>
				<view class="panel-arrow" :class="{ open: expanded }">
					<ui-icon name="chevron" :size="26" color="#767e79" />
				</view>
			</view>
		</view>
		<view v-if="expanded" class="panel-body">
			<view v-for="row in raw" :key="row.label" class="panel-row">
				<text class="row-label">{{ row.label }}</text>
				<text class="row-value num-tabular">{{ row.value }}</text>
				<text class="row-q" :class="'q-' + row.quality">{{ row.status || qualityText(row.quality) }}</text>
			</view>
		</view>
	</view>
</template>

<script>
import UiIcon from '@/components/ui-icon/ui-icon.vue'
import { qualityLabel } from '@/utils/format.js'
import * as haptics from '@/utils/haptics.js'

export default {
	name: 'data-panel',
	components: { UiIcon },
	props: {
		raw: { type: Array, default: () => [] },
		isReal: { type: Boolean, default: false }
	},
	data() {
		return { expanded: false }
	},
	computed: {
		sourceText() {
			return this.isReal ? '实机读数' : '演示预览'
		}
	},
	methods: {
		toggle() {
			haptics.tapLight()
			this.expanded = !this.expanded
		},
		qualityText(q) {
			if (q === 'invalid') return '待校验'
			if (q === 'not_installed') return '待接入'
			return qualityLabel(q)
		}
	}
}
</script>

<style scoped>
.panel {
	padding: 26rpx 28rpx;
	margin-top: 24rpx;
}
.panel-head {
	display: flex;
	justify-content: space-between;
	align-items: center;
}
.panel-title-wrap {
	display: flex;
	align-items: center;
	gap: 12rpx;
}
.panel-title {
	font-size: 27rpx;
	font-weight: 600;
	color: var(--ink);
}
.panel-right {
	display: flex;
	align-items: center;
	gap: 12rpx;
}
.panel-tag {
	font-size: 19rpx;
	font-weight: 600;
	color: var(--amber-deep);
	background: var(--amber-soft);
	padding: 4rpx 14rpx;
	border-radius: 999rpx;
}
.panel-tag--real {
	color: var(--jade-deep);
	background: var(--jade-soft);
}
.panel-arrow {
	transition: transform 220ms ease;
	display: flex;
	align-items: center;
}
.panel-arrow.open {
	transform: rotate(90deg);
}
.panel-body {
	margin-top: 22rpx;
	border-top: 1rpx solid var(--line);
	padding-top: 18rpx;
}
.panel-row {
	display: flex;
	align-items: center;
	gap: 14rpx;
	padding: 15rpx 0;
	border-bottom: 1rpx solid var(--line);
}
.panel-row:last-child { border-bottom: none; }
.row-label { font-size: 25rpx; color: var(--ink-2); flex: 1; }
.row-value { font-size: 26rpx; font-weight: 600; color: var(--ink); }
.row-q { font-size: 19rpx; font-weight: 600; padding: 4rpx 14rpx; border-radius: 999rpx; flex-shrink: 0; }
.q-ok { color: #249b54; background: #e8f7ee; }
.q-not_installed { color: var(--amber-deep); background: var(--amber-soft); }
.q-stale, .q-offline, .q-invalid, .q-calibrating { color: #757776; background: #efefef; }
</style>
