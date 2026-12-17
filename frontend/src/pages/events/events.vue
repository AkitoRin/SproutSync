<template>
	<view class="dewy-canvas events-page" :class="{ 'reduce-motion': reduceMotion }">
		<view class="content">
			<!-- 顶部总览与窗口切换卡 -->
			<view class="ledger-head glass-card">
				<view class="ledger-top">
					<view class="ledger-title-group">
						<text class="ledger-title">{{ plant.name }}的近期养护事件</text>
						<text class="ledger-sub num-tabular">{{ coverageText }}</text>
					</view>
					<view v-if="isRealMode" class="ledger-refresh" hover-class="btn-press" @click="onManualRefresh">
						<ui-icon
							name="refresh"
							:size="24"
							color="#171918"
							:spin="(loading || manualRefreshing) && !reduceMotion"
						/>
						<text class="ledger-refresh-txt">刷新</text>
					</view>
				</view>

				<!-- 7 / 14 / 30 天时间窗 -->
				<view v-if="isRealMode" class="range-seg">
					<view
						v-for="d in dayOptions"
						:key="d"
						class="range-btn"
						:class="{ active: days === d }"
						@click="onChangeDays(d)"
					>近 {{ d }} 天</view>
				</view>
			</view>

			<!-- 事件分类筛选胶囊 -->
			<view class="filter-strip">
				<view
					v-for="tab in filterTabs"
					:key="tab.key"
					class="filter-pill"
					:class="{ active: activeFilter === tab.key }"
					@click="onSelectFilter(tab.key)"
				>
					<text>{{ tab.label }}</text>
					<text class="filter-count num-tabular">{{ tab.count }}</text>
				</view>
			</view>

			<!-- 事件时间线 -->
			<view v-if="loading && !allItems.length" class="empty-card glass-card">
				<text class="empty-txt">正在整理养护事件台账…</text>
			</view>
			<view v-else-if="!visibleItems.length" class="empty-card glass-card">
				<text class="empty-txt">{{ emptyMessage }}</text>
			</view>
			<template v-else>
				<diary-item v-for="item in visibleItems" :key="item.id" :item="item" />

				<view v-if="hasMore" class="load-more-btn glass-card" hover-class="btn-press" @click="showMore">
					<text>加载更多（已显示 {{ visibleItems.length }} / {{ filteredItems.length }} 条）</text>
				</view>
				<view v-else class="end-note num-tabular">
					共 {{ filteredItems.length }} 条记录 · 已展示全部
				</view>
			</template>
		</view>
	</view>
</template>

<script>
import * as mock from '@/utils/mock.js'
import * as motion from '@/utils/motion.js'
import * as profile from '@/utils/profile.js'
import * as haptics from '@/utils/haptics.js'
import { filterDiaryEvents, mapCareEventToDiaryItem, normalizeDemoDiaryItem } from '@/utils/events.js'
import { fetchCareHistoryService } from '@/api/services.js'

import DiaryItem from '@/components/diary-item/diary-item.vue'
import UiIcon from '@/components/ui-icon/ui-icon.vue'

export default {
	name: 'events-page',
	components: { DiaryItem, UiIcon },
	data() {
		return {
			plant: profile.DEFAULT_PROFILE,
			isRealMode: true,
			reduceMotion: false,
			days: 14,
			dayOptions: [7, 14, 30],
			activeFilter: 'all',
			pageLimit: 20,
			loading: false,
			manualRefreshing: false,
			careHistory: null
		}
	},
	computed: {
		allItems() {
			if (!this.isRealMode) {
				const name = this.plant.name || '沐芽'
				return mock.DIARY.map((item) => normalizeDemoDiaryItem(item, name))
			}
			const events = Array.isArray(this.careHistory?.events) ? this.careHistory.events : []
			const now = Date.now()
			return events.map((ev) => mapCareEventToDiaryItem(ev, now))
		},
		filterTabs() {
			const counts = { all: this.allItems.length, watering: 0, lighting: 0, guard: 0 }
			for (const item of this.allItems) {
				if (item.category === 'watering') counts.watering += 1
				else if (item.category === 'lighting') counts.lighting += 1
				else counts.guard += 1
			}
			return [
				{ key: 'all', label: '全部', count: counts.all },
				{ key: 'watering', label: '浇水', count: counts.watering },
				{ key: 'lighting', label: '补光', count: counts.lighting },
				{ key: 'guard', label: '安全与姿态', count: counts.guard }
			]
		},
		filteredItems() {
			return filterDiaryEvents(this.allItems, this.activeFilter)
		},
		visibleItems() {
			return this.filteredItems.slice(0, this.pageLimit)
		},
		hasMore() {
			return this.filteredItems.length > this.visibleItems.length
		},
		coverageText() {
			if (!this.isRealMode) return '演示预览数据 · 共 ' + this.allItems.length + ' 条'
			if (!this.careHistory) return '正在读取服务端记录…'
			if (this.careHistory.accessState === 'AUTH_REQUIRED') return '请登录后查看当前养成舱养护事件'
			if (this.careHistory.accessState === 'BINDING_REQUIRED') return '绑定控制板 B 后自动记录操作与状态'
			const obsDays = Number(this.careHistory.observedDays || 0)
			return `近 ${this.days} 天内有 ${obsDays} 天有效观测`
		},
		emptyMessage() {
			if (!this.isRealMode) return '该分类下暂无演示事件'
			if (this.careHistory?.accessState === 'AUTH_REQUIRED') return '当前尚未登录，登录后可查看你的专属养成舱事件台账。'
			if (this.careHistory?.accessState === 'BINDING_REQUIRED') return '尚未绑定控制板 B，绑定后所有浇水、补光与守护事件都会沉淀在这里。'
			return this.activeFilter === 'all'
				? `近 ${this.days} 天内暂无关键养护或保护事件`
				: `近 ${this.days} 天内该分类下暂无记录`
		}
	},
	onShow() {
		motion.sync(this)
		this.plant = profile.getProfile()
		this.isRealMode = profile.getConnectionPrefs().dataMode === 'real'
		if (this.isRealMode) {
			this.loadHistory()
		}
	},
	methods: {
		async loadHistory() {
			if (!this.isRealMode) return
			this.loading = true
			const targetDays = this.days
			try {
				const res = await fetchCareHistoryService({ days: targetDays, limit: 100, source: 'REAL' })
				if (this.days === targetDays) {
					this.careHistory = res
				}
			} finally {
				this.loading = false
			}
		},
		async onManualRefresh() {
			if (!this.isRealMode || this.manualRefreshing) return
			haptics.tapLight()
			this.manualRefreshing = true
			const startedAt = Date.now()
			try {
				await this.loadHistory()
				const rest = 380 - (Date.now() - startedAt)
				if (rest > 0) await new Promise((r) => setTimeout(r, rest))
				uni.showToast({ title: '记录已刷新', icon: 'none', duration: 1200 })
			} finally {
				this.manualRefreshing = false
			}
		},
		onChangeDays(d) {
			if (this.days === d) return
			haptics.tapLight()
			this.days = d
			this.pageLimit = 20
			this.loadHistory()
		},
		onSelectFilter(key) {
			if (this.activeFilter === key) return
			haptics.tapLight()
			this.activeFilter = key
			this.pageLimit = 20
		},
		showMore() {
			haptics.tapLight()
			this.pageLimit += 20
		}
	}
}
</script>

<style scoped>
.events-page {
	padding-bottom: calc(64rpx + env(safe-area-inset-bottom));
}
.content {
	position: relative;
	z-index: 4;
	padding: 20rpx 30rpx 0;
}

.ledger-head {
	padding: 24rpx 26rpx;
	display: flex;
	flex-direction: column;
	gap: 18rpx;
	background: rgba(255, 255, 255, 0.94);
}
.ledger-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16rpx;
}
.ledger-title-group {
	flex: 1;
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 6rpx;
}
.ledger-title {
	font-size: 30rpx;
	font-weight: 700;
	color: var(--ink);
	line-height: 1.25;
}
.ledger-sub {
	font-size: 21rpx;
	color: var(--muted);
	line-height: 1.4;
}
.ledger-refresh {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 8rpx;
	height: 52rpx;
	padding: 0 20rpx;
	border-radius: 999rpx;
	background: #f4f2ec;
	flex-shrink: 0;
}
.ledger-refresh-txt {
	font-size: 22rpx;
	font-weight: 600;
	color: var(--ink);
	line-height: 1;
}

.range-seg {
	display: flex;
	padding: 5rpx;
	border-radius: 999rpx;
	background: #f0efe9;
}
.range-btn {
	flex: 1;
	text-align: center;
	padding: 10rpx 0;
	border-radius: 999rpx;
	font-size: 22rpx;
	font-weight: 600;
	color: var(--muted);
}
.range-btn.active {
	background: #ffffff;
	color: var(--ink);
	box-shadow: 0 2rpx 8rpx rgba(20, 22, 20, 0.08);
}

.filter-strip {
	display: flex;
	flex-wrap: wrap;
	gap: 12rpx;
	margin: 20rpx 0 22rpx;
}
.filter-pill {
	display: inline-flex;
	align-items: center;
	gap: 8rpx;
	padding: 10rpx 20rpx;
	border-radius: 999rpx;
	background: rgba(255, 255, 255, 0.85);
	border: 1rpx solid var(--line);
	font-size: 23rpx;
	font-weight: 500;
	color: var(--ink-2);
}
.filter-pill.active {
	background: var(--ink);
	border-color: var(--ink);
	color: #ffffff;
	font-weight: 600;
}
.filter-count {
	font-size: 20rpx;
	opacity: 0.72;
}

.empty-card {
	padding: 48rpx 28rpx;
	text-align: center;
}
.empty-txt {
	font-size: 24rpx;
	color: var(--muted);
	line-height: 1.55;
}

.load-more-btn {
	padding: 22rpx;
	text-align: center;
	font-size: 24rpx;
	font-weight: 600;
	color: var(--pine-deep);
	margin-top: 8rpx;
}
.end-note {
	text-align: center;
	font-size: 21rpx;
	color: var(--faint);
	padding: 18rpx 0 10rpx;
}
</style>
