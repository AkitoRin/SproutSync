<template>
	<!-- #ifdef H5 -->
	<view></view>
	<!-- #endif -->
	<!-- #ifndef H5 -->
	<view class="dewy-canvas tab-page-pad" :class="{ 'reduce-motion': reduceMotion }" @click="helpDismissTick += 1">
		<view class="ambient-orb ambient-orb--sun orb-1"></view>

		<top-bar>
			<view class="nav-title-col">
				<text class="nav-title">{{ plant.name }}的成长记录</text>
			</view>
		</top-bar>

		<view class="content">
			<!-- 设备同步与数据状态条（静默轮询不闪烁，仅在手动点击刷新时旋转图标） -->
			<view class="record-sync-bar">
				<view class="record-sync-left">
					<view class="record-sync-dot" :class="syncDotClass"></view>
					<text class="record-sync-text num-tabular">{{ recordSyncText }}</text>
				</view>
				<view v-if="isRealMode" class="record-refresh-pill" hover-class="btn-press" @click="onManualRefresh">
					<ui-icon
						name="refresh"
						:size="24"
						color="#171918"
						:spin="manualRefreshing && !reduceMotion"
					/>
					<text class="record-refresh-label">{{ manualRefreshing ? '刷新中' : '刷新' }}</text>
				</view>
			</view>

			<!-- 图 2 + 图 3 同款可审计构成柱图 & 多维折线图 -->
			<audit-charts
				v-if="analytics && analytics.daily.length"
				:analytics="analytics"
				:days="days"
				:dismiss-tick="helpDismissTick"
				@change-days="onChangeDays"
			/>
			<view v-else class="audit-empty glass-card">{{ isRealMode ? '暂无实测养护记录' : '养护记录加载中…' }}</view>

			<!-- 近期养护事件（默认展示最近 6 条，点右侧「更多」进台账查看完整记录） -->
			<view class="section-head">
				<text class="section-title">近期养护事件</text>
				<view class="more-btn" hover-class="btn-press" @click="goEventsPage">
					<text class="more-text">更多</text>
					<ui-icon name="chevron" :size="20" color="#767e79" />
				</view>
			</view>

			<diary-item v-for="item in diaryList" :key="item.id" :item="item" />
			<view v-if="!diaryList.length" class="events-empty glass-card">
				<text class="events-empty-txt">暂无近期养护事件，设备运行或浇水后会自动记录。</text>
			</view>

			<!-- 折叠详细环境读数 -->
			<view v-if="liveStatusText" class="offline-note">{{ liveStatusText }}</view>
			<data-panel v-if="rawRows.length" :raw="rawRows" :is-real="isRealMode" />
		</view>

		<floating-dock active="diary" :plant-name="plant.name" />
	</view>
	<!-- #endif -->
</template>

<script>
import * as mock from '@/utils/mock.js'
import * as format from '@/utils/format.js'
import * as motion from '@/utils/motion.js'
import * as profile from '@/utils/profile.js'
import * as haptics from '@/utils/haptics.js'
import { mapCareEventToDiaryItem, normalizeDemoDiaryItem } from '@/utils/events.js'
import { emptyLiveSensor, expireLiveOverview, fetchLiveOverview } from '@/api/live.js'
import { fetchAnalyticsService, fetchCareHistoryService } from '@/api/services.js'

// #ifdef H5
import { getAuthToken } from '@/api/account.js'
import { navigateWeb } from '@/utils/web-routes.js'
// #endif
import TopBar from '@/components/top-bar/top-bar.vue'
import FloatingDock from '@/components/floating-dock/floating-dock.vue'
import AuditCharts from '@/components/audit-charts/audit-charts.vue'
import DiaryItem from '@/components/diary-item/diary-item.vue'
import DataPanel from '@/components/data-panel/data-panel.vue'
import UiIcon from '@/components/ui-icon/ui-icon.vue'

export default {
	name: 'detail-page',
	components: {
		TopBar,
		FloatingDock,
		AuditCharts,
		DiaryItem,
		DataPanel,
		UiIcon
	},
	// #ifdef H5
	created() {
		if (!getAuthToken()) {
			navigateWeb('/login?redirect=%2Fconsole%2Frecords', { replace: true })
		} else {
			navigateWeb('/console/records', { replace: true })
		}
	},
	// #endif
	data() {
		return {
			plant: profile.DEFAULT_PROFILE,
			days: 7,
			analytics: null,
			careHistory: null,
			reduceMotion: false,
			dataMode: 'real',
			helpDismissTick: 0,
			baseUrl: '',
			liveOverview: null,
			liveError: false,
			manualRefreshing: false
		}
	},
	computed: {
		isRealMode() {
			return this.dataMode === 'real'
		},
		syncDotClass() {
			if (!this.isRealMode) return 'is-demo'
			if (this.liveError) return 'is-err'
			if (this.liveOverview?.onlineCount === 3) return 'is-ok'
			return 'is-wait'
		},
		recordSyncText() {
			if (!this.isRealMode) return '演示预览数据 · 可在「我的」切换实机'
			if (this.liveError) return '暂未连上后端 · 保留上次观测'
			const lastAt = this.liveOverview?.sensor?.lastUpdatedAt
			const clock = format.clockTime(lastAt)
			if (clock) return `最近观测 ${clock}`
			return this.liveOverview ? '等待设备上报' : '正在接入实机记录…'
		},
		liveStatusText() {
			if (!this.isRealMode) return ''
			if (this.liveError) return '暂未连上后端服务，当前读数不可用'
			const offlineNodes = this.liveOverview?.offlineNodes || []
			return offlineNodes.length ? `板 ${offlineNodes.join('、')} 当前未上电或已离线` : ''
		},
		diaryList() {
			if (!this.isRealMode) {
				const name = this.plant.name || '沐芽'
				return mock.DIARY.slice(0, 6).map((item) => normalizeDemoDiaryItem(item, name))
			}
			const now = Date.now()
			const remoteEvents = Array.isArray(this.careHistory?.events) ? this.careHistory.events : []
			if (remoteEvents.length) {
				return remoteEvents.slice(0, 6).map((ev) => mapCareEventToDiaryItem(ev, now))
			}
			const liveEntries = []
			const live = this.liveOverview
			if (!live) return liveEntries
			const { feedbackLux, coverState, pitchDeg } = live.sensor
			const { B: b, C: c } = live.nodes
			if (b.online && feedbackLux != null) {
				liveEntries.push({
					id: 'live-b-' + b.latest.seq,
					date: this.formatShortTime(b.latest.receivedAt),
					text: `补光区参考光照 ${Math.round(feedbackLux)} lx。`,
					mood: feedbackLux < 2000 ? 'lowLight' : 'happy',
					tag: '设备观测'
				})
			}
			if (c.online && (coverState !== 'UNKNOWN' || pitchDeg != null)) {
				const coverText = coverState === 'CLOSED'
					? '舱盖合好'
					: coverState === 'OPEN'
						? '检测到开盖照料'
						: '舱盖状态待确认'
				liveEntries.push({
					id: 'live-c-' + c.lastSeenAt,
					date: this.formatShortTime(c.lastSeenAt),
					text: pitchDeg == null ? coverText : `${coverText} · 俯仰 ${pitchDeg.toFixed(1)}°`,
					mood: coverState === 'CLOSED' ? 'happy' : 'maint',
					tag: '设备观测'
				})
			}
			return liveEntries.slice(0, 6)
		},
		rawRows() {
			if (!this.isRealMode) return mock.RAW_DATA
			const live = this.liveOverview
			const s = live?.sensor || emptyLiveSensor()
			const q = s.quality
			const row = (id, label, value, quality) => {
				const node = live?.nodes[id]
				if (!node?.online) {
					return {
						label,
						value: '—',
						quality: node?.hasHistory ? 'stale' : 'offline',
						status: format.offlineNodeLabel(id, node)
					}
				}
				return { label, value, quality, status: quality === 'stale' ? '读数已过期' : '' }
			}
			const coverText = { CLOSED: '已闭合', OPEN: '已打开' }[s.coverState] || '—'
			const angle = (value) => value == null ? '—' : value.toFixed(2) + '°'
			return [
				row('A', '环境光照', s.lux == null ? '—' : `${s.lux.toFixed(1)} lx`, q.lux),
				row('A', '土壤湿度', s.soilMoisturePct == null ? (q.soil === 'calibrating' && s.soilRaw != null ? `原始值 ${s.soilRaw}` : '—') : `${Math.round(s.soilMoisturePct)} %`, q.soil),
				row('B', '补光区参考光照', s.feedbackLux == null ? '—' : `${s.feedbackLux.toFixed(1)} lx`, q.feedbackLux),
				row('C', '舱盖状态', coverText, coverText === '—' ? 'invalid' : 'ok'),
				row('C', '舱盖倾角', s.pitchDeg == null && s.rollDeg == null ? '—' : `${angle(s.pitchDeg)} / ${angle(s.rollDeg)}`, q.imu)
			]
		}
	},
	// #ifndef H5
	onShow() {
		const app = typeof getApp === 'function' ? getApp() : null
		if (!(app && app.globalData && app.globalData._tabHidden) && typeof uni.hideTabBar === 'function') {
			uni.hideTabBar({
				animation: false,
				success: () => {
					if (app && app.globalData) app.globalData._tabHidden = true
				},
				fail: () => {}
			})
		}
		motion.sync(this)
		this.plant = profile.getProfile()
		const prefs = profile.getConnectionPrefs()
		if (this.dataMode !== prefs.dataMode || this.baseUrl !== prefs.baseUrl) {
			this._liveRequest = null
			this.analytics = null
			this.liveOverview = null
			this.liveError = false
		}
		this.baseUrl = prefs.baseUrl
		this.dataMode = prefs.dataMode
		this.liveOverview = expireLiveOverview(this.liveOverview)
		this.loadLiveOverview()
		this.loadAnalytics()
		this.loadCareHistory()
		this.stopTimer()
		if (this.isRealMode) {
			this._pollTimer = setInterval(() => {
				this.liveOverview = expireLiveOverview(this.liveOverview)
				if (prefs.autoRefresh !== false) this.loadLiveOverview()
			}, 4000)
		}
	},
	onHide() {
		this.helpDismissTick += 1
		this.stopTimer()
	},
	onUnload() { this.stopTimer() },
	// #endif
	methods: {
		stopTimer() {
			clearInterval(this._pollTimer)
			this._pollTimer = null
		},
		async onManualRefresh() {
			if (!this.isRealMode || this.manualRefreshing) return
			haptics.tapLight()
			this.manualRefreshing = true
			const startedAt = Date.now()
			try {
				await Promise.all([
					this.loadLiveOverview(true),
					this.loadAnalytics(),
					this.loadCareHistory()
				])
				const rest = 420 - (Date.now() - startedAt)
				if (rest > 0) await new Promise((r) => setTimeout(r, rest))
				uni.showToast({
					title: this.liveError ? '刷新失败，保留上次观测' : '记录已刷新',
					icon: 'none',
					duration: 1400
				})
			} finally {
				this.manualRefreshing = false
			}
		},
		async loadLiveOverview(force = false) {
			if (!this.isRealMode || (this._liveRequest && !force)) return
			const request = {}
			this._liveRequest = request
			try {
				const overview = await fetchLiveOverview({ source: 'REAL', limit: 12, baseUrl: this.baseUrl })
				if (this._liveRequest === request) {
					this.liveOverview = overview
					this.liveError = false
				}
			} catch (e) {
				if (this._liveRequest === request) {
					this.liveError = true
				}
			} finally {
				if (this._liveRequest === request) this._liveRequest = null
			}
		},
		async loadAnalytics() {
			const { days, isRealMode, baseUrl } = this
			const analytics = await fetchAnalyticsService({ days, source: isRealMode ? 'REAL' : 'SIM' })
			if (this.days === days && this.isRealMode === isRealMode && this.baseUrl === baseUrl) this.analytics = analytics
		},
		async loadCareHistory() {
			const { days, isRealMode, baseUrl } = this
			if (!isRealMode) {
				this.careHistory = null
				return
			}
			const history = await fetchCareHistoryService({ days, limit: 25, source: 'REAL' })
			if (this.days === days && this.isRealMode === isRealMode && this.baseUrl === baseUrl) {
				this.careHistory = history
			}
		},
		onChangeDays(d) {
			if (this.days === d) return
			haptics.tapLight()
			this.days = d
			this.loadAnalytics()
			this.loadCareHistory()
		},
		goEventsPage() {
			haptics.tapLight()
			uni.navigateTo({ url: '/pages/events/events' })
		},
		formatShortTime(iso) {
			if (!iso) return '--:--'
			const d = new Date(iso)
			if (isNaN(d.getTime())) return '--:--'
			const p = (n) => (n < 10 ? '0' + n : '' + n)
			return `${p(d.getHours())}:${p(d.getMinutes())}`
		}
	}
}
</script>

<style scoped>
.orb-1 { width: 380rpx; height: 380rpx; top: -110rpx; right: -120rpx; }

.nav-title-col { display: flex; flex-direction: column; }
.nav-title { font-size: 38rpx; font-weight: 700; color: var(--ink); line-height: 1.15; }

.content {
	position: relative;
	z-index: 4;
	padding: 10rpx 30rpx 0;
}

.record-sync-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16rpx;
	min-height: 52rpx;
	margin: 4rpx 4rpx 18rpx;
}
.record-sync-left {
	display: flex;
	align-items: center;
	gap: 10rpx;
	min-width: 0;
}
.record-sync-dot {
	width: 12rpx;
	height: 12rpx;
	border-radius: 50%;
	flex-shrink: 0;
	background: var(--faint);
}
.record-sync-dot.is-ok { background: var(--pine); }
.record-sync-dot.is-wait { background: var(--amber); }
.record-sync-dot.is-err { background: var(--clay); }
.record-sync-dot.is-demo { background: var(--cobalt); }
.record-sync-text {
	font-size: 22rpx;
	color: var(--muted);
	line-height: 1.35;
}
.record-refresh-pill {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 8rpx;
	height: 48rpx;
	padding: 0 18rpx;
	border-radius: 999rpx;
	background: #ffffff;
	border: 1rpx solid var(--line);
	box-sizing: border-box;
	flex-shrink: 0;
}
.record-refresh-label {
	font-size: 21rpx;
	font-weight: 600;
	color: var(--ink);
	line-height: 1;
}

.section-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin: 34rpx 4rpx 16rpx;
}
.section-title { font-size: 28rpx; font-weight: 700; color: var(--ink); }
.more-btn {
	display: inline-flex;
	align-items: center;
	gap: 4rpx;
	padding: 6rpx 10rpx 6rpx 16rpx;
	border-radius: 999rpx;
}
.more-text {
	font-size: 23rpx;
	font-weight: 600;
	color: var(--muted);
	line-height: 1;
}
.events-empty {
	padding: 28rpx 24rpx;
	text-align: center;
	margin-bottom: 18rpx;
}
.events-empty-txt {
	font-size: 23rpx;
	color: var(--muted);
}
.audit-empty { padding: 26rpx; color: var(--muted); font-size: 24rpx; }
.offline-note { margin: 22rpx 4rpx 0; font-size: 22rpx; color: var(--clay-deep); line-height: 1.5; }
</style>
