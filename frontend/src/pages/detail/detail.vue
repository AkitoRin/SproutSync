<template>
	<!-- #ifdef H5 -->
	<view></view>
	<!-- #endif -->
	<!-- #ifndef H5 -->
	<view class="dewy-canvas tab-page-pad" :class="{ 'reduce-motion': reduceMotion }">
		<view class="ambient-orb ambient-orb--sun orb-1"></view>

		<top-bar>
			<view class="nav-title-col">
				<text class="nav-eyebrow">AUDIT &amp; JOURNAL</text>
				<text class="nav-title">{{ plant.name }}的成长记录</text>
			</view>
		</top-bar>

		<view class="content">
			<!-- 图 2 + 图 3 同款可审计构成柱图 & 多维折线图 -->
			<audit-charts
				v-if="analytics && analytics.daily.length"
				:analytics="analytics"
				:days="days"
				@change-days="onChangeDays"
			/>
			<view v-else class="audit-empty glass-card">{{ isRealMode ? '暂无实测养护记录' : '养护记录加载中…' }}</view>

			<!-- 近期养护记录时间线 -->
			<view class="section-head">
				<text class="section-title">近期养护事件</text>
				<text class="section-badge" :class="{ real: isRealMode }">
					{{ isRealMode ? (diaryList.length ? '实测记录' : '暂无实测记录') : '演示记录' }}
				</text>
			</view>

			<diary-item v-for="item in diaryList" :key="item.id" :item="item" />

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
import { offlineNodeLabel } from '@/utils/format.js'
import * as motion from '@/utils/motion.js'
import * as profile from '@/utils/profile.js'
import * as haptics from '@/utils/haptics.js'
import { emptyLiveSensor, expireLiveOverview, fetchLiveOverview } from '@/api/live.js'
import { fetchAnalyticsService } from '@/api/services.js'

// #ifdef H5
import { getAuthToken } from '@/api/account.js'
import { navigateWeb } from '@/utils/web-routes.js'
// #endif
import TopBar from '@/components/top-bar/top-bar.vue'
import FloatingDock from '@/components/floating-dock/floating-dock.vue'
import AuditCharts from '@/components/audit-charts/audit-charts.vue'
import DiaryItem from '@/components/diary-item/diary-item.vue'
import DataPanel from '@/components/data-panel/data-panel.vue'

export default {
	name: 'detail-page',
	components: {
		TopBar,
		FloatingDock,
		AuditCharts,
		DiaryItem,
		DataPanel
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
			reduceMotion: false,
			dataMode: 'real',
			baseUrl: '',
			liveOverview: null,
			liveError: false
		}
	},
	computed: {
		isRealMode() {
			return this.dataMode === 'real'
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
				return mock.DIARY.map((item) => ({
					...item,
					text: item.text.replace(/沐芽/g, name)
				}))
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
					tag: '实测'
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
					tag: '实测'
				})
			}
			return liveEntries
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
						status: offlineNodeLabel(id, node)
					}
				}
				return { label, value, quality, status: quality === 'stale' ? '读数已过期' : '' }
			}
			const coverText = { CLOSED: '已闭合', OPEN: '已打开' }[s.coverState] || '—'
			const angle = (value) => value == null ? '—' : value.toFixed(2) + '°'
			const climate = [
				s.temperatureC == null ? '—' : `${s.temperatureC}°C`,
				s.humidityPct == null ? '—' : `${s.humidityPct}%`
			]
			return [
				row('A', '环境光照', s.lux == null ? '—' : `${s.lux.toFixed(1)} lx`, q.lux),
				row('A', '土壤湿度', s.soilMoisturePct == null ? '—' : `${Math.round(s.soilMoisturePct)} %`, q.soil),
				row('A', '空气温湿度', climate.every((part) => part === '—') ? '—' : climate.join(' / '), q.air),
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
		this.stopTimer()
		if (this.isRealMode) {
			this._pollTimer = setInterval(() => {
				this.liveOverview = expireLiveOverview(this.liveOverview)
				if (prefs.autoRefresh !== false) this.loadLiveOverview()
			}, 4000)
		}
	},
	onHide() { this.stopTimer() },
	onUnload() { this.stopTimer() },
	// #endif
	methods: {
		stopTimer() {
			clearInterval(this._pollTimer)
			this._pollTimer = null
		},
		async loadLiveOverview() {
			if (!this.isRealMode || this._liveRequest) return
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
					this.liveOverview = null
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
		onChangeDays(d) {
			if (this.days === d) return
			haptics.tapLight()
			this.days = d
			this.loadAnalytics()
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
.nav-eyebrow { font-size: 18rpx; letter-spacing: 3rpx; color: var(--muted); font-weight: 600; }
.nav-title { font-size: 38rpx; font-weight: 700; color: var(--ink); margin-top: 2rpx; }

.content {
	position: relative;
	z-index: 4;
	padding: 20rpx 30rpx 0;
}

.section-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin: 34rpx 4rpx 16rpx;
}
.section-title { font-size: 28rpx; font-weight: 700; color: var(--ink); }
.section-badge {
	font-size: 20rpx;
	font-weight: 600;
	color: var(--muted);
	background: #efeee8;
	padding: 4rpx 14rpx;
	border-radius: 999rpx;
}
.section-badge.real { color: var(--pine-deep); background: var(--pine-soft); }
.audit-empty { padding: 26rpx; color: var(--muted); font-size: 24rpx; }
.offline-note { margin: 22rpx 4rpx 0; font-size: 22rpx; color: var(--clay-deep); line-height: 1.5; }
</style>
