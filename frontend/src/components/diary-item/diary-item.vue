<template>
	<view class="diary-item glass-card">
		<view class="diary-badge" :class="'tone-' + tone">
			<ui-icon :name="iconName" :size="34" :color="iconColor" :stroke-width="2" />
		</view>
		<view class="diary-body">
			<view class="diary-top">
				<text class="diary-date num-tabular">{{ item.date }}</text>
				<text v-if="item.tag" class="diary-tag" :class="'tag-' + tone">{{ item.tag }}</text>
			</view>
			<view class="diary-text">{{ item.text }}</view>
		</view>
	</view>
</template>

<script>
import UiIcon from '@/components/ui-icon/ui-icon.vue'

const MOOD_STYLE = {
	happy: { icon: 'sun', color: '#1f9d62', tone: 'jade' },
	thirsty: { icon: 'drop', color: '#2684c2', tone: 'sky' },
	lowLight: { icon: 'lamp', color: '#c97d1e', tone: 'amber' },
	sleeping: { icon: 'moon', color: '#6b75a8', tone: 'muted' },
	maint: { icon: 'shield', color: '#c25e3e', tone: 'peach' }
}

export default {
	name: 'diary-item',
	components: { UiIcon },
	props: {
		item: { type: Object, default: () => ({}) }
	},
	computed: {
		styleCfg() {
			return MOOD_STYLE[this.item && this.item.mood] || MOOD_STYLE.happy
		},
		iconName() { return this.styleCfg.icon },
		iconColor() { return this.styleCfg.color },
		tone() { return this.styleCfg.tone }
	}
}
</script>

<style scoped>
.diary-item {
	display: flex;
	align-items: flex-start;
	gap: 22rpx;
	padding: 24rpx 26rpx;
	margin-bottom: 18rpx;
}
.diary-badge {
	width: 72rpx;
	height: 72rpx;
	border-radius: 22rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.tone-jade { background: var(--jade-soft); }
.tone-sky { background: var(--sky-soft); }
.tone-amber { background: var(--amber-soft); }
.tone-peach { background: var(--peach-soft); }
.tone-muted { background: rgba(122, 146, 132, 0.14); }

.diary-body {
	flex: 1;
	min-width: 0;
}
.diary-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12rpx;
	margin-bottom: 8rpx;
}
.diary-date {
	font-size: 22rpx;
	color: var(--muted);
	font-weight: 500;
}
.diary-tag {
	font-size: 18rpx;
	font-weight: 600;
	padding: 2rpx 12rpx;
	border-radius: 999rpx;
}
.tag-jade { color: var(--jade-deep); background: var(--jade-soft); }
.tag-sky { color: var(--sky-deep); background: var(--sky-soft); }
.tag-amber { color: var(--amber-deep); background: var(--amber-soft); }
.tag-peach { color: var(--peach-deep); background: var(--peach-soft); }
.tag-muted { color: var(--muted); background: rgba(122, 146, 132, 0.14); }

.diary-text {
	font-size: 26rpx;
	color: var(--ink);
	line-height: 1.55;
}
</style>
